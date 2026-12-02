use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

use russh::client::{self, Handle};
use russh::{ChannelMsg, Disconnect};
use serde::Deserialize;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Manager, State};
use tokio::sync::mpsc;

use super::auth::HopSecret;
use super::connect::{default_known_hosts, establish, ConnectContext, Established, TerminalSize};
use super::errors::ConnectError;
use super::events::SessionEvent;
use super::handler::{ClientHandler, EventSink, PendingAnswers, PendingHostKeys};
use super::message::Message;
use crate::connections::Connection;

pub enum Input {
    Data(Vec<u8>),
    Resize { cols: u32, rows: u32 },
    Close,
}

#[derive(Default)]
pub struct SshState {
    sessions: Mutex<HashMap<String, mpsc::UnboundedSender<Input>>>,
    handles: Mutex<HashMap<String, Arc<Handle<ClientHandler>>>>,
    pending_host_keys: PendingHostKeys,
    pending_answers: PendingAnswers,
}

impl SshState {
    pub(super) fn pending_host_keys(&self) -> PendingHostKeys {
        self.pending_host_keys.clone()
    }

    pub(super) fn pending_answers(&self) -> PendingAnswers {
        self.pending_answers.clone()
    }

    pub(super) fn handle(&self, session_id: &str) -> Option<Arc<Handle<ClientHandler>>> {
        self.handles
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(session_id)
            .cloned()
    }

    fn send(&self, session_id: &str, input: Input) -> Result<(), String> {
        let sessions = self.sessions.lock().unwrap_or_else(PoisonError::into_inner);
        let sender = sessions
            .get(session_id)
            .ok_or_else(|| "unknown session".to_string())?;
        sender.send(input).map_err(|_| "session ended".to_string())
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectRequest {
    pub session_id: String,
    pub connection: Connection,
    #[serde(default)]
    pub route: Vec<Connection>,
    #[serde(default)]
    pub secrets: Vec<HopSecret>,
    pub cols: u32,
    pub rows: u32,
}

#[tauri::command]
pub async fn ssh_connect(
    app: AppHandle,
    state: State<'_, SshState>,
    request: ConnectRequest,
    events: Channel<SessionEvent>,
    output: Channel<InvokeResponseBody>,
) -> Result<(), ConnectError> {
    let sink_channel = events.clone();
    let sink: EventSink = Arc::new(move |event| {
        let _ = sink_channel.send(event);
    });
    let context = ConnectContext {
        session_id: request.session_id.clone(),
        events: sink,
        pending_host_keys: state.pending_host_keys.clone(),
        pending_answers: state.pending_answers.clone(),
        known_hosts: default_known_hosts(),
        remote_forwards: Default::default(),
    };
    let Established { handle, channel } = establish(
        context,
        &request.route,
        &request.connection,
        &request.secrets,
        TerminalSize {
            cols: request.cols,
            rows: request.rows,
        },
    )
    .await?;

    let (sender, receiver) = mpsc::unbounded_channel();
    let handle = Arc::new(handle);
    state
        .sessions
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .insert(request.session_id.clone(), sender);
    state
        .handles
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .insert(request.session_id.clone(), handle.clone());

    let session_id = request.session_id;
    tauri::async_runtime::spawn(async move {
        let reason = pump(handle, channel, receiver, output).await;
        let ssh = app.state::<SshState>();
        ssh.sessions
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(&session_id);
        ssh.handles
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(&session_id);
        app.state::<super::sftp::SftpState>().forget(&session_id);
        app.state::<super::edit::EditState>()
            .disconnect_session(&session_id);
        let _ = events.send(SessionEvent::Closed { reason });
    });
    Ok(())
}

async fn pump(
    handle: Arc<Handle<ClientHandler>>,
    channel: russh::Channel<client::Msg>,
    mut inputs: mpsc::UnboundedReceiver<Input>,
    output: Channel<InvokeResponseBody>,
) -> Message {
    let (mut reader, writer) = channel.split();
    let mut exit_status = None;

    let reason = loop {
        tokio::select! {
            message = reader.wait() => match message {
                Some(ChannelMsg::Data { data }) | Some(ChannelMsg::ExtendedData { data, .. }) => {
                    let _ = output.send(InvokeResponseBody::Raw(data.to_vec()));
                }
                Some(ChannelMsg::ExitStatus { exit_status: status }) => exit_status = Some(status),
                Some(ChannelMsg::Close) | None => {
                    break match exit_status {
                        Some(status) => Message::SessionExited { status },
                        None if handle.is_closed() => Message::ConnectionLost,
                        None => Message::SessionEnded,
                    };
                }
                Some(_) => {}
            },
            input = inputs.recv() => match input {
                Some(Input::Data(bytes)) => {
                    if writer.data_bytes(bytes).await.is_err() {
                        break Message::ConnectionLost;
                    }
                }
                Some(Input::Resize { cols, rows }) => {
                    let _ = writer.window_change(cols, rows, 0, 0).await;
                }
                Some(Input::Close) | None => {
                    let _ = writer.close().await;
                    break Message::SessionClosed;
                }
            },
        }
    };

    let _ = handle.disconnect(Disconnect::ByApplication, "", "").await;
    reason
}

#[tauri::command]
pub fn ssh_write(
    state: State<'_, SshState>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    state.send(&session_id, Input::Data(data.into_bytes()))
}

#[tauri::command]
pub fn ssh_resize(
    state: State<'_, SshState>,
    session_id: String,
    cols: u32,
    rows: u32,
) -> Result<(), String> {
    state.send(&session_id, Input::Resize { cols, rows })
}

#[tauri::command]
pub fn ssh_close(state: State<'_, SshState>, session_id: String) {
    let _ = state.send(&session_id, Input::Close);
}

#[tauri::command]
pub fn ssh_answer_auth_prompt(
    state: State<'_, SshState>,
    session_id: String,
    answers: Option<Vec<String>>,
) {
    let sender = state
        .pending_answers
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .remove(&session_id);
    if let Some(sender) = sender {
        let _ = sender.send(answers);
    }
}

#[tauri::command]
pub fn ssh_answer_host_key(state: State<'_, SshState>, session_id: String, accept: bool) {
    let sender = state
        .pending_host_keys
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .remove(&session_id);
    if let Some(sender) = sender {
        let _ = sender.send(accept);
    }
}
