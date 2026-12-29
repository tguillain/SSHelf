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
        /// `None` for a server never seen. Otherwise the types of its recorded keys, empty when
        /// they cannot be read.
        #[serde(rename = "knownAlgorithms")]
        known_algorithms: Option<Vec<String>>,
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
