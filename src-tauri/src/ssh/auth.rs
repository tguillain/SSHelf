use std::path::PathBuf;
use std::sync::{Arc, PoisonError};
use std::time::Duration;

use russh::client::{AuthResult, Handle, KeyboardInteractiveAuthResponse, Prompt};
use russh::keys::agent::client::AgentClient;
use russh::keys::agent::AgentIdentity;
use russh::keys::{load_secret_key, PrivateKeyWithHashAlg};
use russh::{MethodKind, MethodSet};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::sync::oneshot;

use super::errors::{ConnectError, ErrorCode};
use super::events::{AuthQuestion, SessionEvent};
use super::handler::{ClientHandler, EventSink, PendingAnswers};
use super::message::Message;
use crate::connections::{AuthMethod, Connection};
use crate::secrets;

#[cfg(windows)]
const OPENSSH_AGENT_PIPE: &str = r"\\.\pipe\openssh-ssh-agent";
const ANSWER_TIMEOUT: Duration = Duration::from_secs(300);
const PASSWORD_WORDS: [&str; 2] = ["password", "mot de passe"];

pub struct Asker<'a> {
    pub session_id: &'a str,
    pub server: &'a str,
    pub events: &'a EventSink,
    pub pending: &'a PendingAnswers,
}

impl Asker<'_> {
    async fn ask(
        &self,
        name: String,
        instructions: String,
        prompts: &[Prompt],
    ) -> Result<Vec<String>, ConnectError> {
        let (sender, receiver) = oneshot::channel();
        self.pending
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(self.session_id.to_string(), sender);
        (self.events)(SessionEvent::AuthPrompt {
            server: self.server.to_string(),
            name,
            instructions,
            questions: prompts
                .iter()
                .map(|prompt| AuthQuestion {
                    text: prompt.prompt.clone(),
                    echo: prompt.echo,
                })
                .collect(),
        });
        let answer = tokio::time::timeout(ANSWER_TIMEOUT, receiver).await;
        self.pending
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(self.session_id);
        match answer {
            Ok(Ok(Some(answers))) if answers.len() == prompts.len() => Ok(answers),
            _ => Err(ConnectError::new(
                ErrorCode::Cancelled,
                Message::LoginCancelled,
            )),
        }
    }
}

enum Questions {
    Accepted,
    Rejected { user_answered: bool },
}

fn offers_questions(methods: &MethodSet) -> bool {
    methods.contains(&MethodKind::KeyboardInteractive)
}

fn is_password_question(prompts: &[Prompt]) -> bool {
    let [prompt] = prompts else {
        return false;
    };
    let text = prompt.prompt.to_lowercase();
    !prompt.echo && PASSWORD_WORDS.iter().any(|word| text.contains(word))
}

/// Answers the server's keyboard-interactive questions. A known password answers
/// the first question that is clearly a password prompt; everything else is asked.
async fn answer_questions(
    handle: &mut Handle<ClientHandler>,
    user: &str,
    asker: &Asker<'_>,
    mut password: Option<&str>,
) -> Result<Questions, ConnectError> {
    let mut user_answered = false;
    let mut response = handle
        .authenticate_keyboard_interactive_start(user, None)
        .await?;
    loop {
        match response {
            KeyboardInteractiveAuthResponse::Success => return Ok(Questions::Accepted),
            KeyboardInteractiveAuthResponse::Failure { .. } => {
                return Ok(Questions::Rejected { user_answered })
            }
            KeyboardInteractiveAuthResponse::InfoRequest {
                name,
                instructions,
                prompts,
            } => {
                let answers = if prompts.is_empty() {
                    Vec::new()
                } else if let Some(known) = password.filter(|_| is_password_question(&prompts)) {
                    password = None;
                    vec![known.to_string()]
                } else {
                    user_answered = true;
                    asker.ask(name, instructions, &prompts).await?
                };
                response = handle
                    .authenticate_keyboard_interactive_respond(answers)
                    .await?;
            }
        }
    }
}

fn answers_rejected() -> ConnectError {
    ConnectError::new(ErrorCode::AuthFailed, Message::AnswersRejected)
}

/// Runs the extra step a server asks for after accepting a first method.
async fn second_step(
    handle: &mut Handle<ClientHandler>,
    connection: &Connection,
    asker: &Asker<'_>,
) -> Result<(), ConnectError> {
    (asker.events)(SessionEvent::Progress {
        message: Message::SecondStep,
    });
    match answer_questions(handle, &connection.user, asker, None).await? {
        Questions::Accepted => Ok(()),
        Questions::Rejected { .. } => Err(answers_rejected()),
    }
}

fn needs_second_step(result: &AuthResult) -> bool {
    matches!(
        result,
        AuthResult::Failure {
            remaining_methods,
            partial_success: true,
        } if offers_questions(remaining_methods)
    )
}

pub struct Secret<'a> {
    pub value: Option<&'a str>,
    pub remember: bool,
}

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HopSecret {
    pub connection_id: String,
    pub value: String,
    pub remember: bool,
}

pub fn secret_for<'a>(secrets: &'a [HopSecret], connection_id: &str) -> Secret<'a> {
    secrets
        .iter()
        .find(|secret| secret.connection_id == connection_id)
        .map_or(
            Secret {
                value: None,
                remember: false,
            },
            |secret| Secret {
                value: Some(secret.value.as_str()),
                remember: secret.remember,
            },
        )
}

pub async fn authenticate(
    handle: &mut Handle<ClientHandler>,
    connection: &Connection,
    secret: Secret<'_>,
    asker: &Asker<'_>,
) -> Result<(), ConnectError> {
    match connection.auth {
        AuthMethod::Password => with_password(handle, connection, secret, asker).await,
        AuthMethod::Key => with_key(handle, connection, secret, asker).await,
        AuthMethod::Agent => with_agent(handle, connection, asker).await,
    }
}

fn password_account(connection: &Connection) -> String {
    format!(
        "password:{}@{}:{}",
        connection.user, connection.host, connection.port
    )
}

fn passphrase_account(path: &std::path::Path) -> String {
    format!("passphrase:{}", path.display())
}

fn ssh_dir() -> Result<PathBuf, ConnectError> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(|home| PathBuf::from(home).join(".ssh"))
        .ok_or_else(|| ConnectError::new(ErrorCode::Key, Message::HomeNotFound))
}

async fn with_password(
    handle: &mut Handle<ClientHandler>,
    connection: &Connection,
    secret: Secret<'_>,
    asker: &Asker<'_>,
) -> Result<(), ConnectError> {
    let account = password_account(connection);
    let stored = if secret.value.is_none() {
        secrets::read(&account)
    } else {
        None
    };
    let Some(password) = secret.value.map(str::to_string).or_else(|| stored.clone()) else {
        return Err(ConnectError::new(
            ErrorCode::PasswordRequired,
            Message::PasswordNeeded {
                user: connection.user.clone(),
                host: connection.host.clone(),
            },
        ));
    };

    let remember = || {
        if secret.remember && secret.value.is_some() {
            let _ = secrets::store(&account, &password);
        }
    };
    let password_rejected = || {
        if stored.is_some() {
            secrets::forget(&account);
        }
        ConnectError::new(ErrorCode::PasswordRequired, Message::PasswordRejected)
    };

    let result = handle
        .authenticate_password(&connection.user, &password)
        .await?;
    if result.success() {
        remember();
        return Ok(());
    }
    if needs_second_step(&result) {
        second_step(handle, connection, asker).await?;
        remember();
        return Ok(());
    }
    let AuthResult::Failure {
        remaining_methods, ..
    } = &result
    else {
        return Err(password_rejected());
    };
    if remaining_methods.contains(&MethodKind::Password) || !offers_questions(remaining_methods) {
        return Err(password_rejected());
    }
    match answer_questions(handle, &connection.user, asker, Some(&password)).await? {
        Questions::Accepted => {
            remember();
            Ok(())
        }
        Questions::Rejected {
            user_answered: false,
        } => Err(password_rejected()),
        Questions::Rejected { .. } => Err(answers_rejected()),
    }
}

async fn with_key(
    handle: &mut Handle<ClientHandler>,
    connection: &Connection,
    secret: Secret<'_>,
    asker: &Asker<'_>,
) -> Result<(), ConnectError> {
    let path = ssh_dir()?.join(&connection.key_name);
    if !path.exists() {
        return Err(ConnectError::new(
            ErrorCode::Key,
            Message::KeyNotFound {
                path: path.display().to_string(),
            },
        ));
    }
    let account = passphrase_account(&path);
    let stored = if secret.value.is_none() {
        secrets::read(&account)
    } else {
        None
    };
    let passphrase = secret.value.map(str::to_string).or_else(|| stored.clone());

    let key = match load_secret_key(&path, passphrase.as_deref()) {
        Ok(key) => key,
        Err(_) if passphrase.is_some() => {
            if stored.is_some() {
                secrets::forget(&account);
            }
            return Err(ConnectError::new(
                ErrorCode::PassphraseRequired,
                Message::PassphraseRejected,
            ));
        }
        Err(russh::keys::Error::KeyIsEncrypted) => {
            return Err(ConnectError::new(
                ErrorCode::PassphraseRequired,
                Message::PassphraseNeeded {
                    key_name: connection.key_name.clone(),
                },
            ));
        }
        Err(error) => {
            return Err(ConnectError::new(
                ErrorCode::Key,
                Message::KeyUnreadable {
                    key_name: connection.key_name.clone(),
                    detail: error.to_string(),
                },
            ));
        }
    };
    if secret.remember {
        if let Some(typed) = secret.value {
            let _ = secrets::store(&account, typed);
        }
    }

    let hash_alg = handle.best_supported_rsa_hash().await?.flatten();
    let result = handle
        .authenticate_publickey(
            &connection.user,
            PrivateKeyWithHashAlg::new(Arc::new(key), hash_alg),
        )
        .await?;
    if result.success() {
        Ok(())
    } else if needs_second_step(&result) {
        second_step(handle, connection, asker).await
    } else {
        Err(ConnectError::new(
            ErrorCode::AuthFailed,
            Message::KeyRejected {
                key_name: connection.key_name.clone(),
                user: connection.user.clone(),
            },
        ))
    }
}

enum AgentOutcome {
    Accepted,
    SecondStep,
    Rejected,
}

async fn try_agent<S>(
    handle: &mut Handle<ClientHandler>,
    user: &str,
    mut agent: AgentClient<S>,
) -> Result<AgentOutcome, ConnectError>
where
    S: AsyncRead + AsyncWrite + Unpin + Send,
{
    let identities = agent.request_identities().await.map_err(|error| {
        ConnectError::new(
            ErrorCode::Agent,
            Message::AgentError {
                detail: error.to_string(),
            },
        )
    })?;
    let hash_alg = handle.best_supported_rsa_hash().await?.flatten();
    for identity in identities {
        let AgentIdentity::PublicKey { key, .. } = identity else {
            continue;
        };
        if let Ok(result) = handle
            .authenticate_publickey_with(user, key, hash_alg, &mut agent)
            .await
        {
            if result.success() {
                return Ok(AgentOutcome::Accepted);
            }
            if needs_second_step(&result) {
                return Ok(AgentOutcome::SecondStep);
            }
        }
    }
    Ok(AgentOutcome::Rejected)
}

async fn finish_agent(
    handle: &mut Handle<ClientHandler>,
    connection: &Connection,
    asker: &Asker<'_>,
    outcome: AgentOutcome,
) -> Option<Result<(), ConnectError>> {
    match outcome {
        AgentOutcome::Accepted => Some(Ok(())),
        AgentOutcome::SecondStep => Some(second_step(handle, connection, asker).await),
        AgentOutcome::Rejected => None,
    }
}

#[cfg(windows)]
async fn with_agent(
    handle: &mut Handle<ClientHandler>,
    connection: &Connection,
    asker: &Asker<'_>,
) -> Result<(), ConnectError> {
    let mut reachable = false;
    if let Ok(agent) = AgentClient::connect_named_pipe(OPENSSH_AGENT_PIPE).await {
        reachable = true;
        let outcome = try_agent(handle, &connection.user, agent).await?;
        if let Some(done) = finish_agent(handle, connection, asker, outcome).await {
            return done;
        }
    }
    if let Ok(agent) = AgentClient::connect_pageant().await {
        reachable = true;
        let outcome = try_agent(handle, &connection.user, agent).await?;
        if let Some(done) = finish_agent(handle, connection, asker, outcome).await {
            return done;
        }
    }
    Err(agent_failure(reachable, connection))
}

#[cfg(unix)]
async fn with_agent(
    handle: &mut Handle<ClientHandler>,
    connection: &Connection,
    asker: &Asker<'_>,
) -> Result<(), ConnectError> {
    let agent = AgentClient::connect_env().await;
    let reachable = agent.is_ok();
    if let Ok(agent) = agent {
        let outcome = try_agent(handle, &connection.user, agent).await?;
        if let Some(done) = finish_agent(handle, connection, asker, outcome).await {
            return done;
        }
    }
    Err(agent_failure(reachable, connection))
}

fn agent_failure(reachable: bool, connection: &Connection) -> ConnectError {
    if reachable {
        ConnectError::new(
            ErrorCode::AuthFailed,
            Message::AgentKeysRejected {
                user: connection.user.clone(),
            },
        )
    } else {
        ConnectError::new(ErrorCode::Agent, Message::AgentUnreachable)
    }
}
