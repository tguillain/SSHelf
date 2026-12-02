use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use russh::client::Handle;
use russh::Disconnect;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::watch;
use tokio::task::JoinSet;

use super::auth::HopSecret;
use super::connect::{default_known_hosts, open_authenticated, ConnectContext};
use super::errors::ConnectError;
use super::events::SessionEvent;
use super::handler::{ClientHandler, EventSink, RemoteForwards};
use super::message::Message;
use super::session::SshState;
use super::socks;
use crate::connections::{Connection, Tunnel, TunnelKind};

const HEALTH_CHECK_INTERVAL: Duration = Duration::from_secs(1);
const REMOTE_BIND_ADDRESS: &str = "localhost";

struct Running {
    generation: u64,
    stop: watch::Sender<bool>,
}

#[derive(Default)]
pub struct TunnelState {
    running: Mutex<HashMap<String, Running>>,
    generations: AtomicU64,
}

impl TunnelState {
    fn stop(&self, connection_id: &str) {
        let running = self
            .running
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(connection_id);
        if let Some(running) = running {
            let _ = running.stop.send(true);
        }
    }

    fn register(&self, connection_id: &str, stop: watch::Sender<bool>) -> u64 {
        let generation = self.generations.fetch_add(1, Ordering::Relaxed);
        self.running
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(connection_id.to_string(), Running { generation, stop });
        generation
    }

    fn forget(&self, connection_id: &str, generation: u64) {
        let mut running = self.running.lock().unwrap_or_else(PoisonError::into_inner);
        if running
            .get(connection_id)
            .is_some_and(|entry| entry.generation == generation)
        {
            running.remove(connection_id);
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelStartRequest {
    pub connection: Connection,
    #[serde(default)]
    pub route: Vec<Connection>,
    #[serde(default)]
    pub secrets: Vec<HopSecret>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ForwardStatus {
    pub tunnel_id: String,
    pub port: u16,
    pub error: Option<Message>,
}

impl ForwardStatus {
    fn new(tunnel: &Tunnel, port: u16, error: Option<Message>) -> Self {
        Self {
            tunnel_id: tunnel.id.clone(),
            port,
            error,
        }
    }
}

pub fn host_key_session_id(connection_id: &str) -> String {
    format!("tunnel:{connection_id}")
}

pub(super) async fn bind_all(
    tunnels: &[Tunnel],
) -> (Vec<(TcpListener, Tunnel)>, Vec<ForwardStatus>) {
    let mut listeners = Vec::new();
    let mut statuses = Vec::new();
    for tunnel in tunnels
        .iter()
        .filter(|tunnel| tunnel.kind != TunnelKind::Remote)
    {
        match TcpListener::bind((Ipv4Addr::LOCALHOST, tunnel.local_port)).await {
            Ok(listener) => {
                statuses.push(ForwardStatus::new(tunnel, tunnel.local_port, None));
                listeners.push((listener, tunnel.clone()));
            }
            Err(error) => statuses.push(ForwardStatus::new(
                tunnel,
                tunnel.local_port,
                Some(Message::PortUnavailable {
                    detail: error.to_string(),
                }),
            )),
        }
    }
    (listeners, statuses)
}

pub(super) async fn request_remote(
    handle: &Handle<ClientHandler>,
    tunnels: &[Tunnel],
    forwards: &RemoteForwards,
) -> Vec<ForwardStatus> {
    let mut statuses = Vec::new();
    for tunnel in tunnels
        .iter()
        .filter(|tunnel| tunnel.kind == TunnelKind::Remote)
    {
        let port = u32::from(tunnel.remote_port);
        forwards
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(port, (tunnel.local_host.clone(), tunnel.local_port));
        let error = match handle.tcpip_forward(REMOTE_BIND_ADDRESS, port).await {
            Ok(_) => None,
            Err(russh::Error::RequestDenied) => Some(Message::RemotePortRefused),
            Err(error) => Some(Message::PortUnavailable {
                detail: error.to_string(),
            }),
        };
        if error.is_some() {
            forwards
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .remove(&port);
        }
        statuses.push(ForwardStatus::new(tunnel, tunnel.remote_port, error));
    }
    statuses
}

fn in_tunnel_order(tunnels: &[Tunnel], mut statuses: Vec<ForwardStatus>) -> Vec<ForwardStatus> {
    statuses.sort_by_key(|status| {
        tunnels
            .iter()
            .position(|tunnel| tunnel.id == status.tunnel_id)
    });
    statuses
}

async fn forward(
    handle: Arc<Handle<ClientHandler>>,
    mut socket: TcpStream,
    origin: SocketAddr,
    tunnel: Tunnel,
) {
    let channel = handle
        .channel_open_direct_tcpip(
            tunnel.remote_host,
            u32::from(tunnel.remote_port),
            origin.ip().to_string(),
            u32::from(origin.port()),
        )
        .await;
    let Ok(channel) = channel else {
        return;
    };
    let mut stream = channel.into_stream();
    let _ = tokio::io::copy_bidirectional(&mut socket, &mut stream).await;
}

async fn proxy(handle: Arc<Handle<ClientHandler>>, mut socket: TcpStream, origin: SocketAddr) {
    let Ok(target) = socks::handshake(&mut socket).await else {
        return;
    };
    let channel = handle
        .channel_open_direct_tcpip(
            target.host,
            u32::from(target.port),
            origin.ip().to_string(),
            u32::from(origin.port()),
        )
        .await;
    let Ok(channel) = channel else {
        let _ = socks::reply(&mut socket, socks::REPLY_HOST_UNREACHABLE).await;
        return;
    };
    if socks::reply(&mut socket, socks::REPLY_SUCCEEDED)
        .await
        .is_err()
    {
        return;
    }
    let mut stream = channel.into_stream();
    let _ = tokio::io::copy_bidirectional(&mut socket, &mut stream).await;
}

async fn accept_loop(listener: TcpListener, handle: Arc<Handle<ClientHandler>>, tunnel: Tunnel) {
    let mut connections = JoinSet::new();
    while let Ok((socket, origin)) = listener.accept().await {
        let _ = socket.set_nodelay(true);
        if tunnel.kind == TunnelKind::Socks {
            connections.spawn(proxy(handle.clone(), socket, origin));
        } else {
            connections.spawn(forward(handle.clone(), socket, origin, tunnel.clone()));
        }
    }
}

pub(super) async fn supervise(
    handle: Arc<Handle<ClientHandler>>,
    listeners: Vec<(TcpListener, Tunnel)>,
    mut stop: watch::Receiver<bool>,
) -> Message {
    let mut accepting = JoinSet::new();
    for (listener, tunnel) in listeners {
        accepting.spawn(accept_loop(listener, handle.clone(), tunnel));
    }
    let reason = loop {
        tokio::select! {
            changed = stop.changed() => {
                if changed.is_err() || *stop.borrow() {
                    break Message::TunnelsStopped;
                }
            }
            () = tokio::time::sleep(HEALTH_CHECK_INTERVAL) => {
                if handle.is_closed() {
                    break Message::ConnectionLost;
                }
            }
        }
    };
    accepting.shutdown().await;
    let _ = handle.disconnect(Disconnect::ByApplication, "", "").await;
    reason
}

#[tauri::command]
pub async fn tunnel_start(
    app: AppHandle,
    ssh: State<'_, SshState>,
    state: State<'_, TunnelState>,
    request: TunnelStartRequest,
    events: Channel<SessionEvent>,
) -> Result<Vec<ForwardStatus>, ConnectError> {
    let connection_id = request.connection.id.clone();
    state.stop(&connection_id);
    let remote_forwards = RemoteForwards::default();

    let sink_channel = events.clone();
    let sink: EventSink = Arc::new(move |event| {
        let _ = sink_channel.send(event);
    });
    let context = ConnectContext {
        session_id: host_key_session_id(&connection_id),
        events: sink,
        pending_host_keys: ssh.pending_host_keys(),
        pending_answers: ssh.pending_answers(),
        known_hosts: default_known_hosts(),
        remote_forwards: remote_forwards.clone(),
    };
    let handle = open_authenticated(
        context,
        &request.route,
        &request.connection,
        &request.secrets,
    )
    .await?;

    let tunnels = &request.connection.tunnels;
    let (listeners, mut statuses) = bind_all(tunnels).await;
    statuses.extend(request_remote(&handle, tunnels, &remote_forwards).await);
    let statuses = in_tunnel_order(tunnels, statuses);
    if statuses.iter().all(|status| status.error.is_some()) {
        let _ = handle.disconnect(Disconnect::ByApplication, "", "").await;
        return Ok(statuses);
    }

    let (stop_sender, stop_receiver) = watch::channel(false);
    let generation = state.register(&connection_id, stop_sender);
    let handle = Arc::new(handle);
    tauri::async_runtime::spawn(async move {
        let reason = supervise(handle, listeners, stop_receiver).await;
        app.state::<TunnelState>()
            .forget(&connection_id, generation);
        let _ = events.send(SessionEvent::Closed { reason });
    });
    Ok(statuses)
}

#[tauri::command]
pub fn tunnel_stop(state: State<'_, TunnelState>, connection_id: String) {
    state.stop(&connection_id);
}
