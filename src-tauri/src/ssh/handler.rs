use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use russh::client;
use russh::keys::{known_hosts, HashAlg, PublicKeyOrCertificate};
use russh::{Channel, ChannelOpenFailure};
use tokio::net::TcpStream;
use tokio::sync::oneshot;

use super::errors::HandlerError;
use super::events::SessionEvent;
use super::known_hosts_line::file_line;
use super::message::Message;
use super::recorded_keys;

const HOST_KEY_PROMPT_TIMEOUT: Duration = Duration::from_secs(300);

pub type PendingHostKeys = Arc<Mutex<HashMap<String, oneshot::Sender<bool>>>>;

pub type PendingAnswers = Arc<Mutex<HashMap<String, oneshot::Sender<Option<Vec<String>>>>>>;

pub type EventSink = Arc<dyn Fn(SessionEvent) + Send + Sync>;

pub type RemoteForwards = Arc<Mutex<HashMap<u32, (String, u16)>>>;

pub struct ClientHandler {
    pub session_id: String,
    pub host: String,
    pub port: u16,
    pub known_hosts: PathBuf,
    pub events: EventSink,
    pub pending_host_keys: PendingHostKeys,
    pub remote_forwards: RemoteForwards,
    #[allow(
        dead_code,
        reason = "held only to keep the jump hosts' connections open"
    )]
    pub keep_alive: Vec<client::Handle<ClientHandler>>,
}

impl ClientHandler {
    async fn ask_user(&self, algorithm: String, fingerprint: String) -> bool {
        let (sender, receiver) = oneshot::channel();
        self.pending_host_keys
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(self.session_id.clone(), sender);
        (self.events)(SessionEvent::HostKeyPrompt {
            host: self.host.clone(),
            port: self.port,
            algorithm,
            fingerprint,
            known_algorithms: recorded_keys::algorithms(&self.known_hosts, &self.host, self.port),
        });
        let accepted = matches!(
            tokio::time::timeout(HOST_KEY_PROMPT_TIMEOUT, receiver).await,
            Ok(Ok(true))
        );
        self.pending_host_keys
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(&self.session_id);
        accepted
    }

    fn progress(&self, message: Message) {
        (self.events)(SessionEvent::Progress { message });
    }
}

impl client::Handler for ClientHandler {
    type Error = HandlerError;

    async fn server_channel_open_forwarded_tcpip(
        &mut self,
        channel: Channel<client::Msg>,
        _connected_address: &str,
        connected_port: u32,
        _originator_address: &str,
        _originator_port: u32,
        reply: client::ChannelOpenHandle,
        _session: &mut client::Session,
    ) -> Result<(), Self::Error> {
        let target = self
            .remote_forwards
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&connected_port)
            .cloned();
        let Some((host, port)) = target else {
            reply
                .reject(ChannelOpenFailure::AdministrativelyProhibited)
                .await;
            return Ok(());
        };
        reply.accept().await;
        tokio::spawn(async move {
            let Ok(mut socket) = TcpStream::connect((host.as_str(), port)).await else {
                let _ = channel.close().await;
                return;
            };
            let _ = socket.set_nodelay(true);
            let mut stream = channel.into_stream();
            let _ = tokio::io::copy_bidirectional(&mut socket, &mut stream).await;
        });
        Ok(())
    }

    async fn check_server_key(
        &mut self,
        server_public_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let PublicKeyOrCertificate::PublicKey { key, .. } = server_public_key else {
            return Err(HandlerError::HostCertificateUnsupported);
        };
        let fingerprint = key.fingerprint(HashAlg::Sha256).to_string();

        match known_hosts::check_known_hosts_path(&self.host, self.port, key, &self.known_hosts) {
            Ok(true) => Ok(true),
            Err(russh::keys::Error::KeyChanged { line }) => Err(HandlerError::HostKeyChanged {
                host: self.host.clone(),
                port: self.port,
                line: file_line(&self.known_hosts, &self.host, self.port, line),
                fingerprint,
            }),
            Ok(false) | Err(_) => {
                if !self
                    .ask_user(key.algorithm().as_str().to_string(), fingerprint)
                    .await
                {
                    return Err(HandlerError::HostKeyRejected);
                }
                match known_hosts::learn_known_hosts_path(
                    &self.host,
                    self.port,
                    key,
                    &self.known_hosts,
                ) {
                    Ok(()) => self.progress(Message::HostKeyLearned),
                    Err(error) => self.progress(Message::HostKeyNotSaved {
                        detail: error.to_string(),
                    }),
                }
                Ok(true)
            }
        }
    }
}
