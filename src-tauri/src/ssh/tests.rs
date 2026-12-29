use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use russh::keys::{decode_secret_key, known_hosts, load_public_key, PrivateKey, PublicKey};
use russh::server::{self, Auth, ChannelOpenHandle, Msg, Session, VerifiedPublicKey};
use russh::{ChannelId, ChannelMsg};
use tempfile::TempDir;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use super::auth::HopSecret;
use super::connect::{establish, open_authenticated, ConnectContext, Established, TerminalSize};
use super::errors::{ConnectError, ErrorCode};
use super::events::SessionEvent;
use super::handler::{PendingHostKeys, RemoteForwards};
use super::message::Message;
use super::sftp::{
    download, join, list, open_sftp, remove_tree, upload, EntryKind, Progress, TransferFailure,
};
use super::tunnels::{bind_all, request_remote, supervise};
use crate::connections::{AuthMethod, Connection, Environment, Tunnel, TunnelKind};

const PASSWORD: &str = "bon-mot-de-passe";
const PASSPHRASE: &str = "test-passphrase";
const FIXTURES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures");

fn fixture(name: &str) -> PathBuf {
    Path::new(FIXTURES).join(name)
}

fn host_key(name: &str) -> PrivateKey {
    let raw = std::fs::read_to_string(fixture(name)).expect("clé d’hôte de test");
    decode_secret_key(&raw, None).expect("clé d’hôte lisible")
}

#[derive(Clone)]
struct TestServer {
    authorized_keys: Arc<Vec<PublicKey>>,
    open_channels: Arc<Mutex<Vec<russh::Channel<Msg>>>>,
    sftp_root: Option<Arc<PathBuf>>,
    raw_channels: Arc<Mutex<Vec<ChannelId>>>,
}

struct TestSftp {
    root: Arc<PathBuf>,
    listings: HashMap<String, Vec<russh_sftp::protocol::File>>,
    files: HashMap<String, std::fs::File>,
    next_handle: u32,
}

fn sftp_ok(id: u32) -> russh_sftp::protocol::Status {
    russh_sftp::protocol::Status {
        id,
        status_code: russh_sftp::protocol::StatusCode::Ok,
        error_message: "Ok".into(),
        language_tag: "en-US".into(),
    }
}

fn io_status(error: std::io::Error) -> russh_sftp::protocol::StatusCode {
    match error.kind() {
        std::io::ErrorKind::NotFound => russh_sftp::protocol::StatusCode::NoSuchFile,
        std::io::ErrorKind::PermissionDenied => russh_sftp::protocol::StatusCode::PermissionDenied,
        _ => russh_sftp::protocol::StatusCode::Failure,
    }
}

impl TestSftp {
    fn local(&self, path: &str) -> PathBuf {
        self.root.join(path.trim_start_matches('/'))
    }
}

impl russh_sftp::server::Handler for TestSftp {
    type Error = russh_sftp::protocol::StatusCode;

    fn unimplemented(&self) -> Self::Error {
        russh_sftp::protocol::StatusCode::OpUnsupported
    }

    async fn realpath(
        &mut self,
        id: u32,
        path: String,
    ) -> Result<russh_sftp::protocol::Name, Self::Error> {
        let path = if path == "." {
            "/home".to_string()
        } else {
            path
        };
        Ok(russh_sftp::protocol::Name {
            id,
            files: vec![russh_sftp::protocol::File::dummy(path)],
        })
    }

    async fn opendir(
        &mut self,
        id: u32,
        path: String,
    ) -> Result<russh_sftp::protocol::Handle, Self::Error> {
        let mut files = Vec::new();
        for entry in std::fs::read_dir(self.local(&path)).map_err(io_status)? {
            let entry = entry.map_err(io_status)?;
            let metadata = std::fs::symlink_metadata(entry.path()).map_err(io_status)?;
            files.push(russh_sftp::protocol::File::new(
                entry.file_name().to_string_lossy().into_owned(),
                russh_sftp::protocol::FileAttributes::from(&metadata),
            ));
        }
        self.listings.insert(path.clone(), files);
        Ok(russh_sftp::protocol::Handle {
            id,
            handle: path.into(),
        })
    }

    async fn readdir(
        &mut self,
        id: u32,
        handle: russh_sftp::protocol::SftpHandle,
    ) -> Result<russh_sftp::protocol::Name, Self::Error> {
        let key = String::from_utf8_lossy(handle.as_bytes()).into_owned();
        match self.listings.remove(&key) {
            Some(files) => Ok(russh_sftp::protocol::Name { id, files }),
            None => Err(russh_sftp::protocol::StatusCode::Eof),
        }
    }

    async fn close(
        &mut self,
        id: u32,
        handle: russh_sftp::protocol::SftpHandle,
    ) -> Result<russh_sftp::protocol::Status, Self::Error> {
        self.files
            .remove(String::from_utf8_lossy(handle.as_bytes()).as_ref());
        Ok(sftp_ok(id))
    }

    async fn open(
        &mut self,
        id: u32,
        filename: String,
        flags: russh_sftp::protocol::OpenFlags,
        _attrs: russh_sftp::protocol::FileAttributes,
    ) -> Result<russh_sftp::protocol::Handle, Self::Error> {
        use russh_sftp::protocol::OpenFlags;
        let file = std::fs::OpenOptions::new()
            .read(flags.contains(OpenFlags::READ))
            .write(flags.contains(OpenFlags::WRITE))
            .create(flags.contains(OpenFlags::CREATE))
            .truncate(flags.contains(OpenFlags::TRUNCATE))
            .open(self.local(&filename))
            .map_err(io_status)?;
        self.next_handle += 1;
        let key = format!("file:{}", self.next_handle);
        self.files.insert(key.clone(), file);
        Ok(russh_sftp::protocol::Handle {
            id,
            handle: key.into(),
        })
    }

    async fn read(
        &mut self,
        id: u32,
        handle: russh_sftp::protocol::SftpHandle,
        offset: u64,
        len: u32,
    ) -> Result<russh_sftp::protocol::Data, Self::Error> {
        use std::io::{Read, Seek, SeekFrom};
        let file = self
            .files
            .get_mut(String::from_utf8_lossy(handle.as_bytes()).as_ref())
            .ok_or(russh_sftp::protocol::StatusCode::Failure)?;
        file.seek(SeekFrom::Start(offset)).map_err(io_status)?;
        let mut data = vec![0; len as usize];
        let read = file.read(&mut data).map_err(io_status)?;
        if read == 0 {
            return Err(russh_sftp::protocol::StatusCode::Eof);
        }
        data.truncate(read);
        Ok(russh_sftp::protocol::Data { id, data })
    }

    async fn write(
        &mut self,
        id: u32,
        handle: russh_sftp::protocol::SftpHandle,
        offset: u64,
        data: Vec<u8>,
    ) -> Result<russh_sftp::protocol::Status, Self::Error> {
        use std::io::{Seek, SeekFrom, Write};
        let file = self
            .files
            .get_mut(String::from_utf8_lossy(handle.as_bytes()).as_ref())
            .ok_or(russh_sftp::protocol::StatusCode::Failure)?;
        file.seek(SeekFrom::Start(offset)).map_err(io_status)?;
        file.write_all(&data).map_err(io_status)?;
        Ok(sftp_ok(id))
    }

    async fn setstat(
        &mut self,
        id: u32,
        path: String,
        attrs: russh_sftp::protocol::FileAttributes,
    ) -> Result<russh_sftp::protocol::Status, Self::Error> {
        #[cfg(unix)]
        if let Some(mode) = attrs.permissions {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(
                self.local(&path),
                std::fs::Permissions::from_mode(mode & 0o7777),
            )
            .map_err(io_status)?;
        }
        #[cfg(not(unix))]
        let _ = (&path, &attrs);
        Ok(sftp_ok(id))
    }

    async fn stat(
        &mut self,
        id: u32,
        path: String,
    ) -> Result<russh_sftp::protocol::Attrs, Self::Error> {
        let metadata = std::fs::metadata(self.local(&path)).map_err(io_status)?;
        Ok(russh_sftp::protocol::Attrs {
            id,
            attrs: (&metadata).into(),
        })
    }

    async fn mkdir(
        &mut self,
        id: u32,
        path: String,
        _attrs: russh_sftp::protocol::FileAttributes,
    ) -> Result<russh_sftp::protocol::Status, Self::Error> {
        std::fs::create_dir(self.local(&path)).map_err(io_status)?;
        Ok(sftp_ok(id))
    }

    async fn rename(
        &mut self,
        id: u32,
        from: String,
        to: String,
    ) -> Result<russh_sftp::protocol::Status, Self::Error> {
        std::fs::rename(self.local(&from), self.local(&to)).map_err(io_status)?;
        Ok(sftp_ok(id))
    }

    async fn remove(
        &mut self,
        id: u32,
        path: String,
    ) -> Result<russh_sftp::protocol::Status, Self::Error> {
        std::fs::remove_file(self.local(&path)).map_err(io_status)?;
        Ok(sftp_ok(id))
    }

    async fn rmdir(
        &mut self,
        id: u32,
        path: String,
    ) -> Result<russh_sftp::protocol::Status, Self::Error> {
        std::fs::remove_dir(self.local(&path)).map_err(io_status)?;
        Ok(sftp_ok(id))
    }
}

impl server::Handler for TestServer {
    type Error = russh::Error;

    async fn auth_password(&mut self, _user: &str, password: &str) -> Result<Auth, Self::Error> {
        Ok(if password == PASSWORD {
            Auth::Accept
        } else {
            Auth::reject()
        })
    }

    async fn auth_publickey(
        &mut self,
        _user: &str,
        key: VerifiedPublicKey<'_>,
    ) -> Result<Auth, Self::Error> {
        let authorized = self
            .authorized_keys
            .iter()
            .any(|candidate| candidate.key_data() == key.public_key.key_data());
        Ok(if authorized {
            Auth::Accept
        } else {
            Auth::reject()
        })
    }

    async fn channel_open_session(
        &mut self,
        channel: russh::Channel<Msg>,
        reply: ChannelOpenHandle,
        _session: &mut Session,
    ) -> Result<(), Self::Error> {
        self.open_channels
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(channel);
        reply.accept().await;
        Ok(())
    }

    async fn subsystem_request(
        &mut self,
        channel: ChannelId,
        name: &str,
        session: &mut Session,
    ) -> Result<(), Self::Error> {
        let opened = {
            let mut open = self
                .open_channels
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            open.iter()
                .position(|candidate| candidate.id() == channel)
                .map(|index| open.remove(index))
        };
        match (name, opened, self.sftp_root.clone()) {
            ("sftp", Some(opened), Some(root)) => {
                self.raw_channels
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .push(channel);
                session.channel_success(channel)?;
                russh_sftp::server::run(
                    opened.into_stream(),
                    TestSftp {
                        root,
                        listings: HashMap::new(),
                        files: HashMap::new(),
                        next_handle: 0,
                    },
                )
                .await;
            }
            _ => session.channel_failure(channel)?,
        }
        Ok(())
    }

    async fn shell_request(
        &mut self,
        channel: ChannelId,
        session: &mut Session,
    ) -> Result<(), Self::Error> {
        session.channel_success(channel)?;
        session.data(channel, b"bienvenue\r\n".to_vec())?;
        Ok(())
    }

    async fn data(
        &mut self,
        channel: ChannelId,
        data: &[u8],
        session: &mut Session,
    ) -> Result<(), Self::Error> {
        if self
            .raw_channels
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .contains(&channel)
        {
            return Ok(());
        }
        session.data(channel, data.to_vec())?;
        Ok(())
    }

    async fn channel_open_direct_tcpip(
        &mut self,
        channel: russh::Channel<Msg>,
        host_to_connect: &str,
        port_to_connect: u32,
        _originator_address: &str,
        _originator_port: u32,
        reply: ChannelOpenHandle,
        _session: &mut Session,
    ) -> Result<(), Self::Error> {
        let Ok(port) = u16::try_from(port_to_connect) else {
            return Ok(());
        };
        let Ok(mut target) = TcpStream::connect((host_to_connect, port)).await else {
            return Ok(());
        };
        self.raw_channels
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(channel.id());
        reply.accept().await;
        tokio::spawn(async move {
            let mut stream = channel.into_stream();
            let _ = tokio::io::copy_bidirectional(&mut target, &mut stream).await;
        });
        Ok(())
    }

    async fn tcpip_forward(
        &mut self,
        address: &str,
        port: &mut u32,
        session: &mut Session,
    ) -> Result<bool, Self::Error> {
        let Ok(requested) = u16::try_from(*port) else {
            return Ok(false);
        };
        let Ok(listener) = TcpListener::bind(("127.0.0.1", requested)).await else {
            return Ok(false);
        };
        let bound = u32::from(listener.local_addr().map_or(0, |local| local.port()));
        *port = bound;
        let address = address.to_string();
        let handle = session.handle();
        let raw_channels = self.raw_channels.clone();
        tokio::spawn(async move {
            while let Ok((mut socket, origin)) = listener.accept().await {
                let Ok(channel) = handle
                    .channel_open_forwarded_tcpip(
                        address.clone(),
                        bound,
                        origin.ip().to_string(),
                        u32::from(origin.port()),
                    )
                    .await
                else {
                    continue;
                };
                raw_channels
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .push(channel.id());
                tokio::spawn(async move {
                    let mut stream = channel.into_stream();
                    let _ = tokio::io::copy_bidirectional(&mut socket, &mut stream).await;
                });
            }
        });
        Ok(true)
    }
}

async fn start_server(host_key_name: &str) -> u16 {
    start_server_with_sftp(host_key_name, None).await
}

async fn start_server_with_sftp(host_key_name: &str, sftp_root: Option<PathBuf>) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("port libre");
    let port = listener.local_addr().expect("adresse locale").port();
    let config = Arc::new(server::Config {
        keys: vec![host_key(host_key_name)],
        auth_rejection_time: Duration::from_millis(5),
        auth_rejection_time_initial: Some(Duration::ZERO),
        ..Default::default()
    });
    let handler = TestServer {
        authorized_keys: Arc::new(vec![
            load_public_key(fixture("client_plain.pub")).expect("clé publique"),
            load_public_key(fixture("client_encrypted.pub")).expect("clé publique"),
        ]),
        open_channels: Arc::default(),
        sftp_root: sftp_root.map(Arc::new),
        raw_channels: Arc::default(),
    };
    tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            let config = config.clone();
            let handler = handler.clone();
            tokio::spawn(async move {
                if let Ok(running) = server::run_stream(config, stream, handler).await {
                    let _ = running.await;
                }
            });
        }
    });
    port
}

fn connection(port: u16, auth: AuthMethod, key_name: &str) -> Connection {
    Connection {
        id: "test".into(),
        name: "test".into(),
        user: "tester".into(),
        host: "127.0.0.1".into(),
        port,
        environment: Environment::Perso,
        auth,
        key_name: key_name.into(),
        tunnels: Vec::new(),
        jump_via: None,
    }
}

fn password_for(connection: &Connection, value: &str) -> HopSecret {
    HopSecret {
        connection_id: connection.id.clone(),
        value: value.to_string(),
        remember: false,
    }
}

fn key_path(name: &str) -> String {
    fixture(name).to_string_lossy().into_owned()
}

struct Client {
    known_hosts: PathBuf,
    events: Arc<Mutex<Vec<SessionEvent>>>,
    _dir: TempDir,
}

impl Client {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("dossier temporaire");
        Self {
            known_hosts: dir.path().join("known_hosts"),
            events: Arc::default(),
            _dir: dir,
        }
    }

    async fn connect(
        &self,
        connection: &Connection,
        secret: Option<&str>,
        trust_unknown_host: bool,
    ) -> Result<Established, ConnectError> {
        let pending: PendingHostKeys = Arc::default();
        let answers = pending.clone();
        let recorded = self.events.clone();
        let context = ConnectContext {
            session_id: "session".into(),
            events: Arc::new(move |event| {
                if matches!(event, SessionEvent::HostKeyPrompt { .. }) {
                    if let Some(sender) = answers
                        .lock()
                        .unwrap_or_else(PoisonError::into_inner)
                        .remove("session")
                    {
                        let _ = sender.send(trust_unknown_host);
                    }
                }
                recorded
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .push(event);
            }),
            pending_host_keys: pending,
            known_hosts: self.known_hosts.clone(),
            remote_forwards: Default::default(),
            pending_answers: Default::default(),
        };
        let secrets: Vec<HopSecret> = secret
            .map(|value| password_for(connection, value))
            .into_iter()
            .collect();
        establish(
            context,
            &[],
            connection,
            &secrets,
            TerminalSize { cols: 80, rows: 24 },
        )
        .await
    }

    fn host_key_prompts(&self) -> usize {
        self.events
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .iter()
            .filter(|event| matches!(event, SessionEvent::HostKeyPrompt { .. }))
            .count()
    }
}

async fn read_until(channel: &mut russh::Channel<russh::client::Msg>, expected: &str) -> String {
    let mut received = String::new();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
    while !received.contains(expected) {
        let message = tokio::time::timeout_at(deadline, channel.wait())
            .await
            .expect("réponse du serveur dans les temps");
        match message {
            Some(ChannelMsg::Data { data }) => received.push_str(&String::from_utf8_lossy(&data)),
            Some(_) => {}
            None => break,
        }
    }
    received
}

fn code_of(result: Result<Established, ConnectError>) -> ErrorCode {
    match result {
        Ok(_) => panic!("la connexion aurait dû échouer"),
        Err(error) => error.code,
    }
}

#[tokio::test]
async fn password_login_opens_an_interactive_shell() {
    let port = start_server("host_a").await;
    let client = Client::new();

    let Established { mut channel, .. } = client
        .connect(
            &connection(port, AuthMethod::Password, ""),
            Some(PASSWORD),
            true,
        )
        .await
        .expect("connexion par mot de passe");

    assert!(read_until(&mut channel, "bienvenue")
        .await
        .contains("bienvenue"));
    channel
        .data(&b"ping-sshelf"[..])
        .await
        .expect("envoi de données");
    assert!(read_until(&mut channel, "ping-sshelf")
        .await
        .contains("ping-sshelf"));
    assert_eq!(client.host_key_prompts(), 1);
}

#[tokio::test]
async fn accepted_host_key_is_remembered() {
    let port = start_server("host_a").await;
    let client = Client::new();
    let target = connection(port, AuthMethod::Password, "");

    client
        .connect(&target, Some(PASSWORD), true)
        .await
        .expect("première connexion");
    let recorded = known_hosts::known_host_keys_path("127.0.0.1", port, &client.known_hosts)
        .expect("known_hosts lisible");
    assert_eq!(recorded.len(), 1);

    client
        .connect(&target, Some(PASSWORD), false)
        .await
        .expect("deuxième connexion sans question");
    assert_eq!(client.host_key_prompts(), 1);
}

#[tokio::test]
async fn refused_host_key_aborts_the_connection() {
    let port = start_server("host_a").await;
    let client = Client::new();

    let result = client
        .connect(
            &connection(port, AuthMethod::Password, ""),
            Some(PASSWORD),
            false,
        )
        .await;

    assert_eq!(code_of(result), ErrorCode::HostKeyRejected);
    assert!(!client.known_hosts.exists());
}

#[tokio::test]
async fn changed_host_key_is_blocked_without_asking() {
    let port = start_server("host_b").await;
    let client = Client::new();
    let previous_key = load_public_key(fixture("host_a.pub")).expect("ancienne clé");
    known_hosts::learn_known_hosts_path("127.0.0.1", port, &previous_key, &client.known_hosts)
        .expect("écriture known_hosts");

    let result = client
        .connect(
            &connection(port, AuthMethod::Password, ""),
            Some(PASSWORD),
            true,
        )
        .await;

    let Err(error) = result else {
        panic!("la connexion aurait dû échouer");
    };
    assert_eq!(error.code, ErrorCode::HostKeyChanged);
    assert!(matches!(
        error.message,
        Message::HostKeyChanged { ref host, port: reported, line: Some(2), .. } if host == "127.0.0.1" && reported == port
    ));
    assert_eq!(client.host_key_prompts(), 0);
}

#[tokio::test]
async fn another_type_of_key_is_told_apart_from_a_new_server() {
    let port = start_server("host_a").await;
    let client = Client::new();
    let target = connection(port, AuthMethod::Password, "");
    std::fs::write(
        &client.known_hosts,
        format!("[127.0.0.1]:{port} ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBHYV8+sWFoOS4eBtLnXZKSEL+ClVoMmEsF7EHRKu8QWCQcaSTyOE6J5BtuUBn+apMR9IBYoOfqfGkt7VL7KMb4A=\n"),
    )
    .expect("écriture known_hosts");

    let refused = client.connect(&target, Some(PASSWORD), false).await;

    assert_eq!(code_of(refused), ErrorCode::HostKeyRejected);
    assert!(client
        .events
        .lock()
        .expect("événements")
        .iter()
        .any(|event| matches!(
            event,
            SessionEvent::HostKeyPrompt { algorithm, known_algorithms: Some(known), .. }
                if algorithm == "ssh-ed25519" && known == &["ecdsa-sha2-nistp256"]
        )));

    client
        .connect(&target, Some(PASSWORD), true)
        .await
        .expect("clé acceptée");
    client
        .connect(&target, Some(PASSWORD), false)
        .await
        .expect("connexion suivante sans question");
    assert_eq!(client.host_key_prompts(), 2);
}

#[tokio::test]
async fn wrong_password_asks_again() {
    let port = start_server("host_a").await;
    let client = Client::new();

    let result = client
        .connect(
            &connection(port, AuthMethod::Password, ""),
            Some("mauvais"),
            true,
        )
        .await;

    assert_eq!(code_of(result), ErrorCode::PasswordRequired);
}

#[tokio::test]
async fn private_key_login_succeeds() {
    let port = start_server("host_a").await;
    let client = Client::new();

    let Established { mut channel, .. } = client
        .connect(
            &connection(port, AuthMethod::Key, &key_path("client_plain")),
            None,
            true,
        )
        .await
        .expect("connexion par clé");

    assert!(read_until(&mut channel, "bienvenue")
        .await
        .contains("bienvenue"));
}

#[tokio::test]
async fn encrypted_key_needs_the_right_passphrase() {
    let port = start_server("host_a").await;
    let client = Client::new();
    let target = connection(port, AuthMethod::Key, &key_path("client_encrypted"));

    assert_eq!(
        code_of(client.connect(&target, Some("mauvaise"), true).await),
        ErrorCode::PassphraseRequired
    );
    client
        .connect(&target, Some(PASSPHRASE), true)
        .await
        .expect("connexion avec la phrase de passe");
}

#[tokio::test]
async fn missing_key_file_is_reported() {
    let port = start_server("host_a").await;
    let client = Client::new();
    let missing = fixture("absente").to_string_lossy().into_owned();

    let result = client
        .connect(&connection(port, AuthMethod::Key, &missing), None, true)
        .await;

    assert_eq!(code_of(result), ErrorCode::Key);
}

#[tokio::test]
async fn unreachable_host_fails_fast() {
    let port = {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("port libre");
        listener.local_addr().expect("adresse").port()
    };
    let client = Client::new();

    let result = client
        .connect(
            &connection(port, AuthMethod::Password, ""),
            Some(PASSWORD),
            true,
        )
        .await;

    assert_eq!(code_of(result), ErrorCode::Network);
}

async fn start_echo_server() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("port libre");
    let port = listener.local_addr().expect("adresse locale").port();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            tokio::spawn(async move {
                let (mut reader, mut writer) = socket.split();
                let _ = tokio::io::copy(&mut reader, &mut writer).await;
            });
        }
    });
    port
}

fn tunnel_to(remote_port: u16) -> Tunnel {
    Tunnel {
        id: "tunnel".into(),
        kind: TunnelKind::Local,
        local_port: 0,
        local_host: "localhost".into(),
        remote_host: "127.0.0.1".into(),
        remote_port,
    }
}

async fn authenticated_handle(port: u16) -> russh::client::Handle<super::handler::ClientHandler> {
    authenticated_handle_with(port, RemoteForwards::default()).await
}

async fn authenticated_handle_with(
    port: u16,
    forwards: RemoteForwards,
) -> russh::client::Handle<super::handler::ClientHandler> {
    let client = Client::new();
    let pending: PendingHostKeys = Arc::default();
    let answers = pending.clone();
    let context = ConnectContext {
        session_id: "tunnel:test".into(),
        events: Arc::new(move |event| {
            if matches!(event, SessionEvent::HostKeyPrompt { .. }) {
                if let Some(sender) = answers
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .remove("tunnel:test")
                {
                    let _ = sender.send(true);
                }
            }
        }),
        pending_host_keys: pending,
        known_hosts: client.known_hosts.clone(),
        remote_forwards: forwards,
        pending_answers: Default::default(),
    };
    let target = connection(port, AuthMethod::Password, "");
    open_authenticated(context, &[], &target, &[password_for(&target, PASSWORD)])
        .await
        .expect("authentification par mot de passe")
}

#[tokio::test]
async fn local_tunnel_carries_data_both_ways_and_stops_on_request() {
    let echo_port = start_echo_server().await;
    let ssh_port = start_server("host_a").await;
    let handle = Arc::new(authenticated_handle(ssh_port).await);

    let (listeners, statuses) = bind_all(&[tunnel_to(echo_port)]).await;
    assert_eq!(statuses.len(), 1);
    assert_eq!(statuses[0].error, None);
    let local = listeners[0].0.local_addr().expect("adresse du tunnel");

    let (stop, stopped) = tokio::sync::watch::channel(false);
    let supervisor = tokio::spawn(supervise(handle, listeners, stopped));

    for message in [&b"ping"[..], &b"second connection"[..]] {
        let mut client = TcpStream::connect(local)
            .await
            .expect("connexion au tunnel");
        client
            .write_all(message)
            .await
            .expect("écriture dans le tunnel");
        let mut received = vec![0; message.len()];
        tokio::time::timeout(Duration::from_secs(5), client.read_exact(&mut received))
            .await
            .expect("réponse dans les temps")
            .expect("lecture depuis le tunnel");
        assert_eq!(received, message);
    }

    stop.send(true).expect("arrêt envoyé");
    let reason = tokio::time::timeout(Duration::from_secs(5), supervisor)
        .await
        .expect("arrêt dans les temps")
        .expect("superviseur terminé");
    assert_eq!(reason, Message::TunnelsStopped);
    assert!(
        TcpStream::connect(local).await.is_err(),
        "le port local doit être libéré"
    );
}

#[tokio::test]
async fn busy_local_port_is_reported_without_blocking_other_tunnels() {
    let taken = TcpListener::bind("127.0.0.1:0").await.expect("port libre");
    let taken_port = taken.local_addr().expect("adresse locale").port();
    let busy = Tunnel {
        local_port: taken_port,
        id: "busy".into(),
        ..tunnel_to(9)
    };
    let free = Tunnel {
        id: "free".into(),
        ..tunnel_to(9)
    };

    let (listeners, statuses) = bind_all(&[busy, free]).await;
    assert_eq!(listeners.len(), 1);
    assert!(
        statuses[0].error.is_some(),
        "le port occupé doit être signalé"
    );
    assert_eq!(statuses[1].error, None);
}

async fn free_port() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("port libre");
    listener.local_addr().expect("adresse locale").port()
}

async fn assert_echoes(stream: &mut TcpStream, message: &[u8]) {
    stream.write_all(message).await.expect("écriture");
    let mut received = vec![0; message.len()];
    tokio::time::timeout(Duration::from_secs(5), stream.read_exact(&mut received))
        .await
        .expect("réponse dans les temps")
        .expect("lecture");
    assert_eq!(received, message);
}

fn remote_tunnel(server_port: u16, local_port: u16) -> Tunnel {
    Tunnel {
        id: "remote".into(),
        kind: TunnelKind::Remote,
        local_port,
        local_host: "localhost".into(),
        remote_host: String::new(),
        remote_port: server_port,
    }
}

#[tokio::test]
async fn remote_tunnel_lets_the_server_reach_this_computer() {
    let echo_port = start_echo_server().await;
    let ssh_port = start_server("host_a").await;
    let forwards = RemoteForwards::default();
    let handle = authenticated_handle_with(ssh_port, forwards.clone()).await;
    let server_port = free_port().await;

    let statuses =
        request_remote(&handle, &[remote_tunnel(server_port, echo_port)], &forwards).await;
    assert_eq!(statuses.len(), 1);
    assert_eq!(statuses[0].error, None);
    assert_eq!(statuses[0].port, server_port);

    for message in [&b"depuis le serveur"[..], &b"encore"[..]] {
        let mut on_server = TcpStream::connect(("127.0.0.1", server_port))
            .await
            .expect("connexion au port du serveur");
        assert_echoes(&mut on_server, message).await;
    }
}

#[tokio::test]
async fn refused_remote_port_is_reported() {
    let ssh_port = start_server("host_a").await;
    let taken = TcpListener::bind("127.0.0.1:0").await.expect("port libre");
    let taken_port = taken.local_addr().expect("adresse locale").port();
    let forwards = RemoteForwards::default();
    let handle = authenticated_handle_with(ssh_port, forwards.clone()).await;

    let statuses = request_remote(&handle, &[remote_tunnel(taken_port, 9)], &forwards).await;
    assert_eq!(statuses[0].error, Some(Message::RemotePortRefused));
    assert!(forwards
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .is_empty());
}

async fn socks_connect(proxy: std::net::SocketAddr, port: u16) -> (TcpStream, u8) {
    let mut client = TcpStream::connect(proxy).await.expect("connexion au proxy");
    client.write_all(&[5, 1, 0]).await.expect("salut SOCKS");
    let mut choice = [0; 2];
    client
        .read_exact(&mut choice)
        .await
        .expect("méthode choisie");
    assert_eq!(choice, [5, 0]);
    let mut request = vec![5, 1, 0, 3, 9];
    request.extend_from_slice(b"127.0.0.1");
    request.extend_from_slice(&port.to_be_bytes());
    client.write_all(&request).await.expect("demande SOCKS");
    let mut reply = [0; 10];
    tokio::time::timeout(Duration::from_secs(5), client.read_exact(&mut reply))
        .await
        .expect("réponse SOCKS dans les temps")
        .expect("réponse SOCKS");
    (client, reply[1])
}

#[tokio::test]
async fn socks_tunnel_proxies_to_hosts_seen_from_the_server() {
    let echo_port = start_echo_server().await;
    let closed_port = free_port().await;
    let ssh_port = start_server("host_a").await;
    let handle = Arc::new(authenticated_handle(ssh_port).await);
    let socks = Tunnel {
        id: "socks".into(),
        kind: TunnelKind::Socks,
        remote_host: String::new(),
        remote_port: 0,
        ..tunnel_to(0)
    };

    let (listeners, statuses) = bind_all(&[socks]).await;
    assert_eq!(statuses[0].error, None);
    let proxy = listeners[0].0.local_addr().expect("adresse du proxy");
    let (_stop, stopped) = tokio::sync::watch::channel(false);
    tokio::spawn(supervise(handle, listeners, stopped));

    let (mut client, code) = socks_connect(proxy, echo_port).await;
    assert_eq!(code, 0);
    assert_echoes(&mut client, b"via le proxy").await;

    let (_, code) = socks_connect(proxy, closed_port).await;
    assert_eq!(code, 4, "une cible injoignable doit être signalée");
}

#[tokio::test]
async fn sftp_lists_creates_renames_and_deletes() {
    let dir = tempfile::tempdir().expect("dossier temporaire");
    let home = dir.path().join("home");
    std::fs::create_dir_all(home.join("app/logs/old")).expect("arborescence");
    std::fs::write(home.join("app/logs/old/2025.log"), b"ancien").expect("fichier");
    std::fs::write(home.join("app/logs/today.log"), b"aujourd'hui").expect("fichier");
    std::fs::write(home.join("Zeta.txt"), b"zeta").expect("fichier");
    std::fs::write(home.join(".env"), b"SECRET=1").expect("fichier");
    #[cfg(unix)]
    std::os::unix::fs::symlink(home.join("app"), home.join("app-link")).expect("lien");

    let ssh_port = start_server_with_sftp("host_a", Some(dir.path().to_path_buf())).await;
    let handle = authenticated_handle(ssh_port).await;
    let sftp = open_sftp(&handle).await.expect("sous-système SFTP");

    let home_path = sftp
        .canonicalize(".")
        .await
        .expect("dossier personnel")
        .to_string();
    assert_eq!(home_path, "/home");

    let entries = list(&sftp, &home_path).await.expect("liste du dossier");
    let names: Vec<&str> = entries.iter().map(|entry| entry.name.as_str()).collect();
    let expected: &[&str] = if cfg!(unix) {
        &["app", "app-link", ".env", "Zeta.txt"]
    } else {
        &["app", ".env", "Zeta.txt"]
    };
    assert_eq!(
        names, expected,
        "dossiers d’abord, puis fichiers, sans tenir compte de la casse"
    );
    if cfg!(unix) {
        let link = entries
            .iter()
            .find(|entry| entry.name == "app-link")
            .expect("lien listé");
        assert_eq!(link.kind, EntryKind::Dir);
        assert!(link.is_link);
    }
    let zeta = entries
        .iter()
        .find(|entry| entry.name == "Zeta.txt")
        .expect("fichier listé");
    assert_eq!(zeta.size, Some(4));
    assert_eq!(zeta.path, "/home/Zeta.txt");

    sftp.create_dir(join(&home_path, "new"))
        .await
        .expect("création du dossier");
    assert!(home.join("new").is_dir());

    sftp.rename(
        join(&home_path, "Zeta.txt"),
        join(&home_path, "new/zeta.txt"),
    )
    .await
    .expect("renommage");
    assert!(home.join("new/zeta.txt").is_file());

    remove_tree(&sftp, &join(&home_path, "app"))
        .await
        .expect("suppression récursive");
    assert!(
        !home.join("app").exists(),
        "le dossier et tout son contenu doivent disparaître"
    );
    if cfg!(unix) {
        assert!(
            home.join("app-link").symlink_metadata().is_ok(),
            "un lien vers le dossier n’est pas suivi"
        );
    }
}

fn sample_bytes(len: usize) -> Vec<u8> {
    (0..len).map(|index| (index * 31 % 251) as u8).collect()
}

#[tokio::test]
async fn sftp_upload_and_download_round_trip_with_progress() {
    let dir = tempfile::tempdir().expect("dossier temporaire");
    let remote_root = dir.path().join("remote");
    std::fs::create_dir_all(remote_root.join("home")).expect("dossier distant");
    let local = dir.path().join("local");
    std::fs::create_dir_all(&local).expect("dossier local");
    let content = sample_bytes(1_300_000);
    std::fs::write(local.join("backup.bin"), &content).expect("fichier local");

    let ssh_port = start_server_with_sftp("host_a", Some(remote_root.clone())).await;
    let handle = authenticated_handle(ssh_port).await;
    let sftp = open_sftp(&handle).await.expect("sous-système SFTP");
    let cancelled = std::sync::atomic::AtomicBool::new(false);

    let mut uploaded = Vec::new();
    upload(
        &sftp,
        &local.join("backup.bin").to_string_lossy(),
        "/home/backup.bin",
        false,
        &cancelled,
        |progress: Progress| uploaded.push((progress.transferred, progress.total)),
    )
    .await
    .expect("envoi");
    assert_eq!(
        std::fs::read(remote_root.join("home/backup.bin")).expect("fichier envoyé"),
        content
    );
    assert!(
        !remote_root.join("home/backup.bin.sshelf-part").exists(),
        "le fichier partiel doit disparaître"
    );
    assert_eq!(
        uploaded.last(),
        Some(&(content.len() as u64, Some(content.len() as u64)))
    );

    let mut downloaded = Vec::new();
    let destination = local.join("copy.bin");
    download(
        &sftp,
        "/home/backup.bin",
        &destination.to_string_lossy(),
        &cancelled,
        |progress: Progress| downloaded.push((progress.transferred, progress.total)),
    )
    .await
    .expect("téléchargement");
    assert_eq!(
        std::fs::read(&destination).expect("fichier téléchargé"),
        content
    );
    assert!(!local.join("copy.bin.sshelf-part").exists());
    assert_eq!(
        downloaded.last(),
        Some(&(content.len() as u64, Some(content.len() as u64)))
    );
}

#[tokio::test]
async fn sftp_upload_replaces_and_cancels_without_leftovers() {
    let dir = tempfile::tempdir().expect("dossier temporaire");
    let remote_root = dir.path().join("remote");
    std::fs::create_dir_all(remote_root.join("home")).expect("dossier distant");
    std::fs::write(remote_root.join("home/notes.txt"), b"ancien contenu").expect("fichier distant");
    let local = dir.path().join("local");
    std::fs::create_dir_all(local.join("a-folder")).expect("dossier local");
    std::fs::write(local.join("notes.txt"), b"nouveau").expect("fichier local");

    let ssh_port = start_server_with_sftp("host_a", Some(remote_root.clone())).await;
    let handle = authenticated_handle(ssh_port).await;
    let sftp = open_sftp(&handle).await.expect("sous-système SFTP");
    let running = std::sync::atomic::AtomicBool::new(false);
    let local_notes = local.join("notes.txt").to_string_lossy().into_owned();

    upload(
        &sftp,
        &local_notes,
        "/home/notes.txt",
        true,
        &running,
        |_: Progress| {},
    )
    .await
    .expect("remplacement");
    assert_eq!(
        std::fs::read(remote_root.join("home/notes.txt")).expect("fichier remplacé"),
        b"nouveau"
    );

    let cancelled = std::sync::atomic::AtomicBool::new(true);
    let result = upload(
        &sftp,
        &local_notes,
        "/home/cancelled.txt",
        false,
        &cancelled,
        |_: Progress| {},
    )
    .await;
    assert_eq!(result, Err(TransferFailure::Cancelled));
    assert!(!remote_root.join("home/cancelled.txt").exists());
    assert!(
        !remote_root.join("home/cancelled.txt.sshelf-part").exists(),
        "un envoi annulé ne laisse rien"
    );

    let result = download(
        &sftp,
        "/home/notes.txt",
        &local.join("cancelled.txt").to_string_lossy(),
        &cancelled,
        |_: Progress| {},
    )
    .await;
    assert_eq!(result, Err(TransferFailure::Cancelled));
    assert!(!local.join("cancelled.txt").exists());
    assert!(
        !local.join("cancelled.txt.sshelf-part").exists(),
        "un téléchargement annulé ne laisse rien"
    );
}

fn write_tree(root: &Path) {
    std::fs::create_dir_all(root.join("logs/2025")).expect("arborescence");
    std::fs::create_dir_all(root.join("empty")).expect("dossier vide");
    std::fs::write(root.join("readme.txt"), b"hello").expect("fichier");
    std::fs::write(root.join("logs/app.log"), sample_bytes(300_000)).expect("fichier");
    std::fs::write(root.join("logs/2025/old.log"), b"old").expect("fichier");
}

fn tree_listing(root: &Path) -> Vec<(String, Option<Vec<u8>>)> {
    let mut found = Vec::new();
    let mut pending = vec![root.to_path_buf()];
    while let Some(dir) = pending.pop() {
        for entry in std::fs::read_dir(&dir).expect("lecture") {
            let path = entry.expect("entrée").path();
            let relative = path
                .strip_prefix(root)
                .expect("relatif")
                .to_string_lossy()
                .replace('\\', "/");
            let metadata = std::fs::symlink_metadata(&path).expect("métadonnées");
            if metadata.is_dir() {
                found.push((format!("{relative}/"), None));
                pending.push(path);
            } else {
                found.push((relative, std::fs::read(&path).ok()));
            }
        }
    }
    found.sort();
    found
}

#[tokio::test]
async fn sftp_folder_round_trip_keeps_structure_and_skips_links() {
    let dir = tempfile::tempdir().expect("dossier temporaire");
    let remote_root = dir.path().join("remote");
    std::fs::create_dir_all(remote_root.join("home")).expect("dossier distant");
    let local = dir.path().join("local");
    write_tree(&local.join("project"));
    #[cfg(unix)]
    std::os::unix::fs::symlink(local.join("project/logs"), local.join("project/logs-link"))
        .expect("lien");

    let ssh_port = start_server_with_sftp("host_a", Some(remote_root.clone())).await;
    let handle = authenticated_handle(ssh_port).await;
    let sftp = open_sftp(&handle).await.expect("sous-système SFTP");
    let running = std::sync::atomic::AtomicBool::new(false);

    let mut updates = Vec::new();
    let summary = upload(
        &sftp,
        &local.join("project").to_string_lossy(),
        "/home/project",
        false,
        &running,
        |progress: Progress| updates.push(progress),
    )
    .await
    .expect("envoi du dossier");
    assert_eq!(summary.files, 3);
    assert!(summary.failed.is_empty());
    assert_eq!(summary.skipped_links, u32::from(cfg!(unix)));
    let last = updates.last().expect("progression");
    assert_eq!((last.files_done, last.files_total), (3, 3));
    assert_eq!(last.transferred, last.total.expect("taille totale"));

    let mut expected = tree_listing(&local.join("project"));
    expected.retain(|(path, _)| !path.starts_with("logs-link"));
    assert_eq!(
        tree_listing(&remote_root.join("home/project")),
        expected,
        "même arborescence, dossier vide compris"
    );

    std::fs::create_dir_all(local.join("downloads/project")).expect("dossier déjà présent");
    let summary = download(
        &sftp,
        "/home/project",
        &local.join("downloads/project").to_string_lossy(),
        &running,
        |_: Progress| {},
    )
    .await
    .expect("téléchargement du dossier");
    assert_eq!(summary.files, 3);
    assert!(
        summary.destination.ends_with("project (1)"),
        "un dossier existant n’est pas écrasé : {}",
        summary.destination
    );
    assert_eq!(tree_listing(&local.join("downloads/project (1)")), expected);
}

#[tokio::test]
async fn sftp_folder_upload_merges_and_reports_failures_without_stopping() {
    let dir = tempfile::tempdir().expect("dossier temporaire");
    let remote_root = dir.path().join("remote");
    std::fs::create_dir_all(remote_root.join("home/project")).expect("dossier distant");
    std::fs::write(remote_root.join("home/project/readme.txt"), b"old remote")
        .expect("fichier distant");
    std::fs::write(remote_root.join("home/project/keep.txt"), b"untouched")
        .expect("fichier distant");
    let local = dir.path().join("local");
    write_tree(&local.join("project"));

    let ssh_port = start_server_with_sftp("host_a", Some(remote_root.clone())).await;
    let handle = authenticated_handle(ssh_port).await;
    let sftp = open_sftp(&handle).await.expect("sous-système SFTP");
    let running = std::sync::atomic::AtomicBool::new(false);

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(
            local.join("project/logs/2025/old.log"),
            std::fs::Permissions::from_mode(0o000),
        )
        .expect("fichier illisible");
    }

    let summary = upload(
        &sftp,
        &local.join("project").to_string_lossy(),
        "/home/project",
        true,
        &running,
        |_: Progress| {},
    )
    .await
    .expect("fusion du dossier");
    assert_eq!(
        std::fs::read(remote_root.join("home/project/readme.txt")).expect("remplacé"),
        b"hello"
    );
    assert_eq!(
        std::fs::read(remote_root.join("home/project/keep.txt")).expect("conservé"),
        b"untouched"
    );
    assert!(remote_root.join("home/project/logs/app.log").is_file());
    if cfg!(unix) && !is_root() {
        assert_eq!(summary.files, 2);
        assert_eq!(summary.failed.len(), 1, "le fichier illisible est signalé");
        assert!(summary.failed[0].path.ends_with("old.log"));
    }

    let cancelled = std::sync::atomic::AtomicBool::new(true);
    let result = upload(
        &sftp,
        &local.join("project").to_string_lossy(),
        "/home/cancelled",
        false,
        &cancelled,
        |_: Progress| {},
    )
    .await;
    assert_eq!(result, Err(TransferFailure::Cancelled));
    let leftovers: Vec<_> = tree_listing(&remote_root.join("home"))
        .into_iter()
        .filter(|(path, _)| path.ends_with(".sshelf-part"))
        .collect();
    assert!(
        leftovers.is_empty(),
        "aucun fichier partiel : {leftovers:?}"
    );
}

fn is_root() -> bool {
    std::env::var("USER").is_ok_and(|user| user == "root")
}

#[cfg(unix)]
#[tokio::test]
async fn sftp_replace_keeps_the_original_permissions() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().expect("dossier temporaire");
    let remote_root = dir.path().join("remote");
    std::fs::create_dir_all(remote_root.join("home")).expect("dossier distant");
    let secret = remote_root.join("home/.env");
    let script = remote_root.join("home/deploy.sh");
    std::fs::write(&secret, b"SECRET=old").expect("fichier distant");
    std::fs::write(&script, b"echo old").expect("fichier distant");
    std::fs::set_permissions(&secret, std::fs::Permissions::from_mode(0o600)).expect("droits");
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).expect("droits");
    let local = dir.path().join("local");
    std::fs::create_dir_all(&local).expect("dossier local");
    std::fs::write(local.join(".env"), b"SECRET=new").expect("fichier local");
    std::fs::write(local.join("deploy.sh"), b"echo new").expect("fichier local");

    let ssh_port = start_server_with_sftp("host_a", Some(remote_root.clone())).await;
    let handle = authenticated_handle(ssh_port).await;
    let sftp = open_sftp(&handle).await.expect("sous-système SFTP");
    let running = std::sync::atomic::AtomicBool::new(false);

    for name in [".env", "deploy.sh"] {
        upload(
            &sftp,
            &local.join(name).to_string_lossy(),
            &format!("/home/{name}"),
            true,
            &running,
            |_: Progress| {},
        )
        .await
        .expect("remplacement");
    }
    let mode = |path: &Path| {
        std::fs::metadata(path)
            .expect("métadonnées")
            .permissions()
            .mode()
            & 0o777
    };
    assert_eq!(std::fs::read(&secret).expect("contenu"), b"SECRET=new");
    assert_eq!(mode(&secret), 0o600, "un fichier privé reste privé");
    assert_eq!(mode(&script), 0o755, "un script reste exécutable");
}

#[tokio::test]
async fn edit_sync_sends_saves_and_detects_server_changes() {
    use super::edit::{remote_stamp, EditSync};
    let dir = tempfile::tempdir().expect("dossier temporaire");
    let remote_root = dir.path().join("remote");
    std::fs::create_dir_all(remote_root.join("home/app")).expect("dossier distant");
    let remote_file = remote_root.join("home/app/docker-compose.yml");
    std::fs::write(&remote_file, b"services: {}\n").expect("fichier distant");
    let local_dir = dir.path().join("edit");
    std::fs::create_dir_all(&local_dir).expect("dossier local");

    let ssh_port = start_server_with_sftp("host_a", Some(remote_root.clone())).await;
    let handle = authenticated_handle(ssh_port).await;
    let sftp = Arc::new(open_sftp(&handle).await.expect("sous-système SFTP"));
    let remote_path = "/home/app/docker-compose.yml".to_string();
    let mut sync = EditSync {
        stamp: remote_stamp(&sftp, &remote_path)
            .await
            .expect("état distant"),
        sftp,
        remote_path,
        local_path: local_dir.join("docker-compose.yml"),
    };

    sync.reload().await.expect("copie locale");
    assert_eq!(
        std::fs::read(&sync.local_path).expect("copie"),
        b"services: {}\n"
    );
    assert!(!sync.changed_on_server().await.expect("comparaison"));

    std::fs::write(&sync.local_path, b"services:\n  web: {}\n").expect("modification locale");
    sync.send().await.expect("envoi");
    assert_eq!(
        std::fs::read(&remote_file).expect("serveur"),
        b"services:\n  web: {}\n"
    );
    assert!(
        !sync.changed_on_server().await.expect("comparaison"),
        "notre propre envoi n’est pas un conflit"
    );

    std::fs::write(&remote_file, b"services:\n  web: {}\n  db: {}\n")
        .expect("modification sur le serveur");
    assert!(
        sync.changed_on_server().await.expect("comparaison"),
        "un changement sur le serveur est détecté"
    );

    sync.reload().await.expect("garder la version du serveur");
    assert_eq!(
        std::fs::read(&sync.local_path).expect("copie"),
        b"services:\n  web: {}\n  db: {}\n"
    );
    assert!(!sync.changed_on_server().await.expect("comparaison"));
}

#[cfg(unix)]
#[test]
fn stale_edit_copies_are_cleaned_but_recent_ones_kept() {
    use super::edit::clean_stale_edits;
    let dir = tempfile::tempdir().expect("dossier temporaire");
    let recent = dir.path().join("recent");
    let stale = dir.path().join("stale");
    std::fs::create_dir_all(&recent).expect("récent");
    std::fs::create_dir_all(&stale).expect("ancien");
    let old = std::time::SystemTime::now() - Duration::from_secs(8 * 24 * 60 * 60);
    std::fs::File::open(&stale)
        .and_then(|folder| folder.set_modified(old))
        .expect("date ancienne");

    clean_stale_edits(dir.path());
    assert!(recent.exists());
    assert!(!stale.exists());
}

struct RouteClient {
    known_hosts: PathBuf,
    prompts: Arc<Mutex<Vec<(String, u16)>>>,
    progress: Arc<Mutex<Vec<Message>>>,
    _dir: TempDir,
}

impl RouteClient {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("dossier temporaire");
        Self {
            known_hosts: dir.path().join("known_hosts"),
            prompts: Arc::default(),
            progress: Arc::default(),
            _dir: dir,
        }
    }

    async fn connect(
        &self,
        route: &[Connection],
        target: &Connection,
        secrets: &[HopSecret],
    ) -> Result<Established, ConnectError> {
        let pending: PendingHostKeys = Arc::default();
        let answers = pending.clone();
        let prompts = self.prompts.clone();
        let progress = self.progress.clone();
        let context = ConnectContext {
            session_id: "route".into(),
            events: Arc::new(move |event| match event {
                SessionEvent::HostKeyPrompt { host, port, .. } => {
                    prompts
                        .lock()
                        .unwrap_or_else(PoisonError::into_inner)
                        .push((host, port));
                    if let Some(sender) = answers
                        .lock()
                        .unwrap_or_else(PoisonError::into_inner)
                        .remove("route")
                    {
                        let _ = sender.send(true);
                    }
                }
                SessionEvent::Progress { message } => progress
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .push(message),
                SessionEvent::Closed { .. } | SessionEvent::AuthPrompt { .. } => {}
            }),
            pending_host_keys: pending,
            known_hosts: self.known_hosts.clone(),
            remote_forwards: Default::default(),
            pending_answers: Default::default(),
        };
        establish(
            context,
            route,
            target,
            secrets,
            TerminalSize { cols: 80, rows: 24 },
        )
        .await
    }
}

fn named(id: &str, name: &str, port: u16) -> Connection {
    Connection {
        id: id.into(),
        name: name.into(),
        ..connection(port, AuthMethod::Password, "")
    }
}

#[tokio::test]
async fn connects_through_a_jump_host_asking_each_server_in_turn() {
    let jump_port = start_server("host_a").await;
    let target_port = start_server("host_b").await;
    let bastion = named("bastion", "bastion", jump_port);
    let target = named("web", "web-prod-02", target_port);
    let client = RouteClient::new();

    let first = client
        .connect(std::slice::from_ref(&bastion), &target, &[])
        .await;
    let error = first.err().expect("mot de passe du rebond demandé");
    assert_eq!(error.code, ErrorCode::PasswordRequired);
    assert_eq!(error.connection_id.as_deref(), Some("bastion"));

    let only_jump = [password_for(&bastion, PASSWORD)];
    let second = client
        .connect(std::slice::from_ref(&bastion), &target, &only_jump)
        .await;
    let error = second.err().expect("mot de passe de la cible demandé");
    assert_eq!(error.code, ErrorCode::PasswordRequired);
    assert_eq!(
        error.connection_id.as_deref(),
        Some("web"),
        "la question nomme le bon serveur"
    );

    let both = [
        password_for(&bastion, PASSWORD),
        password_for(&target, PASSWORD),
    ];
    let Established { mut channel, .. } = client
        .connect(std::slice::from_ref(&bastion), &target, &both)
        .await
        .expect("connexion à travers le rebond");
    assert!(read_until(&mut channel, "bienvenue")
        .await
        .contains("bienvenue"));

    let prompts = client
        .prompts
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .clone();
    assert_eq!(
        prompts,
        vec![
            ("127.0.0.1".to_string(), jump_port),
            ("127.0.0.1".to_string(), target_port)
        ],
        "une empreinte par serveur, la première fois seulement"
    );
    let progress = client
        .progress
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .clone();
    assert!(progress.contains(&Message::Through {
        via: "bastion".into(),
        host: "127.0.0.1".into(),
        port: target_port,
    }));
}

#[tokio::test]
async fn reports_a_target_the_jump_host_cannot_reach() {
    let jump_port = start_server("host_a").await;
    let closed_port = {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("port libre");
        listener.local_addr().expect("adresse").port()
    };
    let bastion = named("bastion", "bastion", jump_port);
    let target = named("web", "web-prod-02", closed_port);
    let client = RouteClient::new();

    let result = client
        .connect(
            std::slice::from_ref(&bastion),
            &target,
            &[password_for(&bastion, PASSWORD)],
        )
        .await;
    let error = result.err().expect("cible injoignable");
    assert_eq!(error.code, ErrorCode::Network);
    assert_eq!(error.connection_id.as_deref(), Some("web"));
    assert!(
        matches!(error.message, Message::JumpUnreachable { ref via, port, .. } if via == "bastion" && port == closed_port)
    );
}

const CODE: &str = "123456";
const PIN: &str = "4242";

#[derive(Clone, Copy, PartialEq, Eq)]
enum QuestionMode {
    KeyThenCode,
    QuestionsOnly,
}

#[derive(Clone)]
struct QuestionServer {
    mode: QuestionMode,
    authorized_key: Arc<PublicKey>,
    stage: u8,
}

fn methods(kinds: &[russh::MethodKind]) -> Option<russh::MethodSet> {
    Some(russh::MethodSet::from(kinds))
}

fn question(text: &'static str, echo: bool) -> (std::borrow::Cow<'static, str>, bool) {
    (text.into(), echo)
}

impl server::Handler for QuestionServer {
    type Error = russh::Error;

    async fn auth_password(&mut self, _user: &str, _password: &str) -> Result<Auth, Self::Error> {
        Ok(Auth::Reject {
            proceed_with_methods: methods(&[
                russh::MethodKind::PublicKey,
                russh::MethodKind::KeyboardInteractive,
            ]),
            partial_success: false,
        })
    }

    async fn auth_publickey(
        &mut self,
        _user: &str,
        key: VerifiedPublicKey<'_>,
    ) -> Result<Auth, Self::Error> {
        if self.mode == QuestionMode::KeyThenCode
            && key.public_key.key_data() == self.authorized_key.key_data()
        {
            return Ok(Auth::Reject {
                proceed_with_methods: methods(&[russh::MethodKind::KeyboardInteractive]),
                partial_success: true,
            });
        }
        Ok(Auth::reject())
    }

    async fn auth_keyboard_interactive<'a>(
        &'a mut self,
        _user: &str,
        _submethods: &str,
        response: Option<server::Response<'a>>,
    ) -> Result<Auth, Self::Error> {
        let answers: Vec<String> = response
            .map(|response| {
                response
                    .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
                    .collect()
            })
            .unwrap_or_default();
        let stage = self.stage;
        self.stage += 1;
        let ask = |prompts| Auth::Partial {
            name: "".into(),
            instructions: "One-time code from your authenticator app".into(),
            prompts,
        };
        Ok(match (self.mode, stage) {
            (QuestionMode::KeyThenCode, 0) => {
                ask(vec![question("Verification code: ", false)].into())
            }
            (QuestionMode::KeyThenCode, 1) if answers == [CODE] => Auth::Accept,
            (QuestionMode::QuestionsOnly, 0) => ask(vec![question("Password: ", false)].into()),
            (QuestionMode::QuestionsOnly, 1) if answers == [PASSWORD] => ask(vec![
                question("Verification code: ", false),
                question("PIN: ", true),
            ]
            .into()),
            (QuestionMode::QuestionsOnly, 2) if answers == [CODE, PIN] => Auth::Accept,
            _ => Auth::reject(),
        })
    }
}

async fn start_question_server(mode: QuestionMode) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("port libre");
    let port = listener.local_addr().expect("adresse locale").port();
    let config = Arc::new(server::Config {
        keys: vec![host_key("host_a")],
        auth_rejection_time: Duration::from_millis(5),
        auth_rejection_time_initial: Some(Duration::ZERO),
        ..Default::default()
    });
    let handler = QuestionServer {
        mode,
        authorized_key: Arc::new(
            load_public_key(fixture("client_plain.pub")).expect("clé publique"),
        ),
        stage: 0,
    };
    tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            let config = config.clone();
            let handler = handler.clone();
            tokio::spawn(async move {
                if let Ok(running) = server::run_stream(config, stream, handler).await {
                    let _ = running.await;
                }
            });
        }
    });
    port
}

type AskedQuestions = Vec<Vec<(String, bool)>>;

/// Logs in, answering each question round with the next entry of `answers`
/// (`None` cancels), and returns what the server asked.
async fn log_in_answering(
    target: &Connection,
    secrets: &[HopSecret],
    answers: Vec<Option<Vec<String>>>,
) -> (Result<(), ConnectError>, AskedQuestions) {
    let client = Client::new();
    let pending_keys: PendingHostKeys = Arc::default();
    let pending_answers: super::handler::PendingAnswers = Arc::default();
    let keys = pending_keys.clone();
    let replies = pending_answers.clone();
    let asked: Arc<Mutex<AskedQuestions>> = Arc::default();
    let recorded = asked.clone();
    let queue = Arc::new(Mutex::new(std::collections::VecDeque::from(answers)));
    let context = ConnectContext {
        session_id: "questions".into(),
        events: Arc::new(move |event| match event {
            SessionEvent::HostKeyPrompt { .. } => {
                if let Some(sender) = keys
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .remove("questions")
                {
                    let _ = sender.send(true);
                }
            }
            SessionEvent::AuthPrompt { questions, .. } => {
                recorded
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .push(questions.into_iter().map(|q| (q.text, q.echo)).collect());
                let reply = queue
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .pop_front()
                    .flatten();
                if let Some(sender) = replies
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .remove("questions")
                {
                    let _ = sender.send(reply);
                }
            }
            SessionEvent::Progress { .. } | SessionEvent::Closed { .. } => {}
        }),
        pending_host_keys: pending_keys,
        known_hosts: client.known_hosts.clone(),
        remote_forwards: Default::default(),
        pending_answers,
    };
    let result = open_authenticated(context, &[], target, secrets)
        .await
        .map(|_| ());
    let asked = asked.lock().unwrap_or_else(PoisonError::into_inner).clone();
    (result, asked)
}

fn answers(values: &[&str]) -> Option<Vec<String>> {
    Some(values.iter().map(|value| (*value).to_string()).collect())
}

#[tokio::test]
async fn key_login_asks_for_the_second_factor() {
    let port = start_question_server(QuestionMode::KeyThenCode).await;
    let target = connection(port, AuthMethod::Key, &key_path("client_plain"));

    let (result, asked) = log_in_answering(&target, &[], vec![answers(&[CODE])]).await;
    assert!(result.is_ok(), "{result:?}");
    assert_eq!(
        asked,
        vec![vec![("Verification code: ".to_string(), false)]]
    );
}

#[tokio::test]
async fn wrong_second_factor_is_reported() {
    let port = start_question_server(QuestionMode::KeyThenCode).await;
    let target = connection(port, AuthMethod::Key, &key_path("client_plain"));

    let (result, _) = log_in_answering(&target, &[], vec![answers(&["000000"])]).await;
    let error = result.expect_err("un code faux doit être refusé");
    assert_eq!(error.code, ErrorCode::AuthFailed);
    assert_eq!(error.message, Message::AnswersRejected);
}

#[tokio::test]
async fn cancelling_the_questions_stops_the_login() {
    let port = start_question_server(QuestionMode::KeyThenCode).await;
    let target = connection(port, AuthMethod::Key, &key_path("client_plain"));

    let (result, _) = log_in_answering(&target, &[], vec![None]).await;
    let error = result.expect_err("annuler doit arrêter la connexion");
    assert_eq!(error.code, ErrorCode::Cancelled);
}

#[tokio::test]
async fn saved_password_answers_the_password_question_then_the_rest_is_asked() {
    let port = start_question_server(QuestionMode::QuestionsOnly).await;
    let target = connection(port, AuthMethod::Password, "");

    let (result, asked) = log_in_answering(
        &target,
        &[password_for(&target, PASSWORD)],
        vec![answers(&[CODE, PIN])],
    )
    .await;
    assert!(result.is_ok(), "{result:?}");
    assert_eq!(
        asked,
        vec![vec![
            ("Verification code: ".to_string(), false),
            ("PIN: ".to_string(), true),
        ]],
        "the password must not be asked again, and both questions come together"
    );
}

#[tokio::test]
async fn wrong_password_through_questions_asks_for_the_password_again() {
    let port = start_question_server(QuestionMode::QuestionsOnly).await;
    let target = connection(port, AuthMethod::Password, "");

    let (result, asked) =
        log_in_answering(&target, &[password_for(&target, "mauvais")], vec![]).await;
    let error = result.expect_err("un mauvais mot de passe doit être refusé");
    assert_eq!(error.code, ErrorCode::PasswordRequired);
    assert_eq!(error.message, Message::PasswordRejected);
    assert!(
        asked.is_empty(),
        "nothing should have been asked: {asked:?}"
    );
}
