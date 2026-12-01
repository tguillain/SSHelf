use std::collections::HashMap;
use std::fmt::Display;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use russh::client::Handle;
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::FileType;
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::State;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

use super::handler::ClientHandler;
use super::session::SshState;

const SUBSYSTEM: &str = "sftp";
const CHUNK_SIZE: usize = 256 * 1024;
const PROGRESS_INTERVAL: Duration = Duration::from_millis(100);
const PARTIAL_SUFFIX: &str = ".sshelf-part";

#[derive(Default)]
pub struct SftpState {
    sessions: Mutex<HashMap<String, Arc<SftpSession>>>,
    transfers: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl SftpState {
    pub fn forget(&self, session_id: &str) {
        self.sessions
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(session_id);
    }

    fn cached(&self, session_id: &str) -> Option<Arc<SftpSession>> {
        self.sessions
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(session_id)
            .cloned()
    }

    fn begin_transfer(&self, transfer_id: &str) -> Arc<AtomicBool> {
        let cancelled = Arc::new(AtomicBool::new(false));
        self.transfers
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(transfer_id.to_string(), cancelled.clone());
        cancelled
    }

    fn end_transfer(&self, transfer_id: &str) {
        self.transfers
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(transfer_id);
    }

    fn cancel_transfer(&self, transfer_id: &str) {
        if let Some(cancelled) = self
            .transfers
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(transfer_id)
        {
            cancelled.store(true, Ordering::Relaxed);
        }
    }

    fn remember(&self, session_id: &str, sftp: Arc<SftpSession>) {
        self.sessions
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(session_id.to_string(), sftp);
    }
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum EntryKind {
    Dir,
    File,
    Other,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub kind: EntryKind,
    pub is_link: bool,
    pub size: Option<u64>,
    pub modified: Option<u32>,
}

fn describe(error: impl Display) -> String {
    error.to_string()
}

pub fn join(parent: &str, name: &str) -> String {
    if parent.ends_with('/') {
        format!("{parent}{name}")
    } else {
        format!("{parent}/{name}")
    }
}

pub async fn open_sftp(handle: &Handle<ClientHandler>) -> Result<SftpSession, String> {
    let channel = handle.channel_open_session().await.map_err(describe)?;
    channel.request_subsystem(true, SUBSYSTEM).await.map_err(describe)?;
    SftpSession::new(channel.into_stream()).await.map_err(describe)
}

async fn session(ssh: &SshState, state: &SftpState, session_id: &str) -> Result<Arc<SftpSession>, String> {
    if let Some(sftp) = state.cached(session_id) {
        return Ok(sftp);
    }
    let handle = ssh
        .handle(session_id)
        .ok_or_else(|| "The connection is closed.".to_string())?;
    let sftp = Arc::new(open_sftp(&handle).await?);
    state.remember(session_id, sftp.clone());
    Ok(sftp)
}

pub async fn list(sftp: &SftpSession, path: &str) -> Result<Vec<Entry>, String> {
    let mut entries = Vec::new();
    for entry in sftp.read_dir(path.to_string()).await.map_err(describe)? {
        let name = entry.file_name().to_string();
        let entry_path = join(path, &name);
        let metadata = entry.metadata();
        let is_link = entry.file_type() == FileType::Symlink;
        let kind = match entry.file_type() {
            FileType::Dir => EntryKind::Dir,
            FileType::File => EntryKind::File,
            FileType::Symlink => match sftp.metadata(entry_path.clone()).await {
                Ok(target) if target.is_dir() => EntryKind::Dir,
                Ok(target) if target.is_regular() => EntryKind::File,
                _ => EntryKind::Other,
            },
            FileType::Other => EntryKind::Other,
        };
        entries.push(Entry {
            name,
            path: entry_path,
            kind,
            is_link,
            size: (kind == EntryKind::File).then_some(metadata.size).flatten(),
            modified: metadata.mtime,
        });
    }
    entries.sort_by(|left, right| {
        (left.kind != EntryKind::Dir)
            .cmp(&(right.kind != EntryKind::Dir))
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
    Ok(entries)
}

pub async fn remove_tree(sftp: &SftpSession, root: &str) -> Result<(), String> {
    let mut pending = vec![root.to_string()];
    let mut visited = Vec::new();
    while let Some(dir) = pending.pop() {
        for entry in sftp.read_dir(dir.clone()).await.map_err(describe)? {
            let path = join(&dir, &entry.file_name().to_string());
            if entry.file_type() == FileType::Dir {
                pending.push(path);
            } else {
                sftp.remove_file(path).await.map_err(describe)?;
            }
        }
        visited.push(dir);
    }
    for dir in visited.into_iter().rev() {
        sftp.remove_dir(dir).await.map_err(describe)?;
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TransferEvent {
    Progress { transferred: u64, total: Option<u64> },
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "code", rename_all = "camelCase")]
pub enum TransferFailure {
    Cancelled,
    Folder,
    Failed { detail: String },
}

fn failed(error: impl Display) -> TransferFailure {
    TransferFailure::Failed {
        detail: error.to_string(),
    }
}

pub async fn copy_with_progress<R, W>(
    reader: &mut R,
    writer: &mut W,
    cancelled: &AtomicBool,
    mut on_progress: impl FnMut(u64),
) -> Result<u64, TransferFailure>
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    let mut buffer = vec![0; CHUNK_SIZE];
    let mut transferred = 0u64;
    let mut last_report = Instant::now();
    loop {
        if cancelled.load(Ordering::Relaxed) {
            return Err(TransferFailure::Cancelled);
        }
        let read = reader.read(&mut buffer).await.map_err(failed)?;
        if read == 0 {
            break;
        }
        writer.write_all(&buffer[..read]).await.map_err(failed)?;
        transferred += read as u64;
        if last_report.elapsed() >= PROGRESS_INTERVAL {
            on_progress(transferred);
            last_report = Instant::now();
        }
    }
    writer.shutdown().await.map_err(failed)?;
    on_progress(transferred);
    Ok(transferred)
}

pub async fn upload(
    sftp: &SftpSession,
    local_path: &str,
    remote_path: &str,
    replace: bool,
    cancelled: &AtomicBool,
    on_progress: impl FnMut(u64, Option<u64>),
) -> Result<(), TransferFailure> {
    let metadata = tokio::fs::metadata(local_path).await.map_err(failed)?;
    if metadata.is_dir() {
        return Err(TransferFailure::Folder);
    }
    let total = Some(metadata.len());
    let partial = format!("{remote_path}{PARTIAL_SUFFIX}");
    let mut on_progress = on_progress;
    let result = async {
        let mut source = tokio::fs::File::open(local_path).await.map_err(failed)?;
        let mut target = sftp.create(partial.clone()).await.map_err(failed)?;
        copy_with_progress(&mut source, &mut target, cancelled, |done| on_progress(done, total)).await?;
        if replace && sftp.try_exists(remote_path.to_string()).await.unwrap_or(false) {
            sftp.remove_file(remote_path.to_string()).await.map_err(failed)?;
        }
        sftp.rename(partial.clone(), remote_path.to_string()).await.map_err(failed)
    }
    .await;
    if result.is_err() {
        let _ = sftp.remove_file(partial).await;
    }
    result
}

pub async fn download(
    sftp: &SftpSession,
    remote_path: &str,
    local_path: &str,
    cancelled: &AtomicBool,
    on_progress: impl FnMut(u64, Option<u64>),
) -> Result<(), TransferFailure> {
    let metadata = sftp.metadata(remote_path.to_string()).await.map_err(failed)?;
    if metadata.is_dir() {
        return Err(TransferFailure::Folder);
    }
    let total = metadata.size;
    let partial = format!("{local_path}{PARTIAL_SUFFIX}");
    let mut on_progress = on_progress;
    let result = async {
        let mut source = sftp.open(remote_path.to_string()).await.map_err(failed)?;
        let mut target = tokio::fs::File::create(&partial).await.map_err(failed)?;
        copy_with_progress(&mut source, &mut target, cancelled, |done| on_progress(done, total)).await?;
        target.sync_all().await.map_err(failed)?;
        drop(target);
        tokio::fs::rename(&partial, local_path).await.map_err(failed)
    }
    .await;
    if result.is_err() {
        let _ = tokio::fs::remove_file(&partial).await;
    }
    result
}

fn reporter(progress: Channel<TransferEvent>) -> impl FnMut(u64, Option<u64>) {
    move |transferred, total| {
        let _ = progress.send(TransferEvent::Progress { transferred, total });
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn sftp_upload(
    ssh: State<'_, SshState>,
    state: State<'_, SftpState>,
    session_id: String,
    transfer_id: String,
    local_path: String,
    remote_path: String,
    replace: bool,
    progress: Channel<TransferEvent>,
) -> Result<(), TransferFailure> {
    let sftp = session(&ssh, &state, &session_id).await.map_err(failed)?;
    let cancelled = state.begin_transfer(&transfer_id);
    let result = upload(&sftp, &local_path, &remote_path, replace, &cancelled, reporter(progress)).await;
    state.end_transfer(&transfer_id);
    result
}

#[tauri::command]
pub async fn sftp_download(
    ssh: State<'_, SshState>,
    state: State<'_, SftpState>,
    session_id: String,
    transfer_id: String,
    remote_path: String,
    local_path: String,
    progress: Channel<TransferEvent>,
) -> Result<(), TransferFailure> {
    let sftp = session(&ssh, &state, &session_id).await.map_err(failed)?;
    let cancelled = state.begin_transfer(&transfer_id);
    let result = download(&sftp, &remote_path, &local_path, &cancelled, reporter(progress)).await;
    state.end_transfer(&transfer_id);
    result
}

#[tauri::command]
pub fn sftp_cancel(state: State<'_, SftpState>, transfer_id: String) {
    state.cancel_transfer(&transfer_id);
}

#[tauri::command]
pub async fn sftp_home(
    ssh: State<'_, SshState>,
    state: State<'_, SftpState>,
    session_id: String,
) -> Result<String, String> {
    let sftp = session(&ssh, &state, &session_id).await?;
    sftp.canonicalize(".").await.map(|path| path.to_string()).map_err(describe)
}

#[tauri::command]
pub async fn sftp_list(
    ssh: State<'_, SshState>,
    state: State<'_, SftpState>,
    session_id: String,
    path: String,
) -> Result<Vec<Entry>, String> {
    let sftp = session(&ssh, &state, &session_id).await?;
    list(&sftp, &path).await
}

#[tauri::command]
pub async fn sftp_create_dir(
    ssh: State<'_, SshState>,
    state: State<'_, SftpState>,
    session_id: String,
    path: String,
) -> Result<(), String> {
    let sftp = session(&ssh, &state, &session_id).await?;
    sftp.create_dir(path).await.map_err(describe)
}

#[tauri::command]
pub async fn sftp_rename(
    ssh: State<'_, SshState>,
    state: State<'_, SftpState>,
    session_id: String,
    from: String,
    to: String,
) -> Result<(), String> {
    let sftp = session(&ssh, &state, &session_id).await?;
    sftp.rename(from, to).await.map_err(describe)
}

#[tauri::command]
pub async fn sftp_delete(
    ssh: State<'_, SshState>,
    state: State<'_, SftpState>,
    session_id: String,
    path: String,
    is_dir: bool,
) -> Result<(), String> {
    let sftp = session(&ssh, &state, &session_id).await?;
    if is_dir {
        remove_tree(&sftp, &path).await
    } else {
        sftp.remove_file(path).await.map_err(describe)
    }
}
