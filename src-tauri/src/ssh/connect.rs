use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use russh::client::{self, Handle};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpStream;

use super::auth::{self, secret_for, HopSecret};
use super::errors::{ConnectError, ErrorCode};
use super::events::SessionEvent;
use super::handler::{ClientHandler, EventSink, PendingAnswers, PendingHostKeys, RemoteForwards};
use super::message::Message;
use super::recorded_keys;
use crate::connections::Connection;

const TCP_CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(330);
const KEEPALIVE_INTERVAL: Duration = Duration::from_secs(20);
const KEEPALIVE_MAX: usize = 3;
const TERMINAL_TYPE: &str = "xterm-256color";

pub struct ConnectContext {
    pub session_id: String,
    pub events: EventSink,
    pub pending_host_keys: PendingHostKeys,
    pub pending_answers: PendingAnswers,
    pub known_hosts: PathBuf,
    pub remote_forwards: RemoteForwards,
}

pub struct TerminalSize {
    pub cols: u32,
    pub rows: u32,
}

pub struct Established {
    pub handle: Handle<ClientHandler>,
    pub channel: russh::Channel<client::Msg>,
}

pub fn default_known_hosts() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_default()
        .join(".ssh")
        .join("known_hosts")
}

fn client_config(known_hosts: &Path, hop: &Connection) -> Arc<client::Config> {
    Arc::new(client::Config {
        keepalive_interval: Some(KEEPALIVE_INTERVAL),
        keepalive_max: KEEPALIVE_MAX,
        nodelay: true,
        preferred: recorded_keys::preferred(known_hosts, &hop.host, hop.port),
        ..Default::default()
    })
}

async fn open_tcp(connection: &Connection) -> Result<TcpStream, ConnectError> {
    let address = (connection.host.as_str(), connection.port);
    match tokio::time::timeout(TCP_CONNECT_TIMEOUT, TcpStream::connect(address)).await {
        Err(_) => Err(ConnectError::new(
            ErrorCode::Timeout,
            Message::TcpTimeout {
                host: connection.host.clone(),
                port: connection.port,
            },
        )),
        Ok(Err(error)) => Err(ConnectError::new(
            ErrorCode::Network,
            Message::TcpUnreachable {
                host: connection.host.clone(),
                port: connection.port,
                detail: error.to_string(),
            },
        )),
        Ok(Ok(stream)) => {
            let _ = stream.set_nodelay(true);
            Ok(stream)
        }
    }
}

pub async fn establish(
    context: ConnectContext,
    route: &[Connection],
    connection: &Connection,
    secrets: &[HopSecret],
    size: TerminalSize,
) -> Result<Established, ConnectError> {
    let handle = open_authenticated(context, route, connection, secrets).await?;
    let channel = handle.channel_open_session().await?;
    channel
        .request_pty(false, TERMINAL_TYPE, size.cols, size.rows, 0, 0, &[])
        .await?;
    channel.request_shell(false).await?;
    Ok(Established { handle, channel })
}

trait Transport: AsyncRead + AsyncWrite + Unpin + Send {}

impl<T: AsyncRead + AsyncWrite + Unpin + Send> Transport for T {}

async fn reach(
    previous: Option<(&Handle<ClientHandler>, &Connection)>,
    hop: &Connection,
    progress: &(dyn Fn(Message) + Sync),
) -> Result<Box<dyn Transport>, ConnectError> {
    let Some((jump, via)) = previous else {
        progress(Message::Connecting {
            host: hop.host.clone(),
            port: hop.port,
        });
        return Ok(Box::new(open_tcp(hop).await?));
    };
    progress(Message::Through {
        via: via.name.clone(),
        host: hop.host.clone(),
        port: hop.port,
    });
    let channel = jump
        .channel_open_direct_tcpip(hop.host.clone(), u32::from(hop.port), "127.0.0.1", 0)
        .await
        .map_err(|error| {
            ConnectError::new(
                ErrorCode::Network,
                Message::JumpUnreachable {
                    via: via.name.clone(),
                    host: hop.host.clone(),
                    port: hop.port,
                    detail: error.to_string(),
                },
            )
        })?;
    Ok(Box::new(channel.into_stream()))
}

pub async fn open_authenticated(
    context: ConnectContext,
    route: &[Connection],
    connection: &Connection,
    secrets: &[HopSecret],
) -> Result<Handle<ClientHandler>, ConnectError> {
    let events = context.events.clone();
    let progress = |message: Message| events(SessionEvent::Progress { message });
    let mut opened: Vec<(Handle<ClientHandler>, &Connection)> = Vec::new();

    for hop in route.iter().chain(std::iter::once(connection)) {
        let previous = opened.last().map(|(handle, via)| (handle, *via));
        let stream = reach(previous, hop, &progress)
            .await
            .map_err(|error| error.for_connection(&hop.id))?;
        let is_target = std::ptr::eq(hop, connection);
        let keep_alive = if is_target {
            opened.drain(..).map(|(handle, _)| handle).collect()
        } else {
            Vec::new()
        };
        let handler = ClientHandler {
            session_id: context.session_id.clone(),
            host: hop.host.clone(),
            port: hop.port,
            known_hosts: context.known_hosts.clone(),
            events: context.events.clone(),
            pending_host_keys: context.pending_host_keys.clone(),
            remote_forwards: if is_target {
                context.remote_forwards.clone()
            } else {
                RemoteForwards::default()
            },
            keep_alive,
        };
        let mut handle = tokio::time::timeout(
            HANDSHAKE_TIMEOUT,
            client::connect_stream(client_config(&context.known_hosts, hop), stream, handler),
        )
        .await
        .map_err(|_| {
            ConnectError::new(ErrorCode::Timeout, Message::HandshakeTimeout).for_connection(&hop.id)
        })?
        .map_err(|error| ConnectError::from(error).for_connection(&hop.id))?;

        progress(Message::Authenticating {
            user: hop.user.clone(),
        });
        let asker = auth::Asker {
            session_id: &context.session_id,
            server: &hop.name,
            events: &context.events,
            pending: &context.pending_answers,
        };
        auth::authenticate(&mut handle, hop, secret_for(secrets, &hop.id), &asker)
            .await
            .map_err(|error| error.for_connection(&hop.id))?;
        if is_target {
            return Ok(handle);
        }
        opened.push((handle, hop));
    }
    unreachable!("the route always ends with the target connection")
}
