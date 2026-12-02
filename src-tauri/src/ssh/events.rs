use serde::Serialize;

use super::message::Message;

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SessionEvent {
    Progress {
        message: Message,
    },
    HostKeyPrompt {
        host: String,
        port: u16,
        algorithm: String,
        fingerprint: String,
    },
    AuthPrompt {
        server: String,
        name: String,
        instructions: String,
        questions: Vec<AuthQuestion>,
    },
    Closed {
        reason: Message,
    },
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AuthQuestion {
    pub text: String,
    pub echo: bool,
}
