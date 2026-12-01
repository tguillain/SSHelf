use std::collections::HashMap;
use std::fmt::Display;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use russh::client::Handle;
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::{FileAttributes, FileType};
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
    channel
        .request_subsystem(true, SUBSYSTEM)
        .await
        .map_err(describe)?;
    SftpSession::new(channel.into_stream())
        .await
        .map_err(describe)
}

pub(super) async fn session(
    ssh: &SshState,
    state: &SftpState,
    session_id: &str,
) -> Result<Arc<SftpSession>, String> {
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
    Progress {
        transferred: u64,
        total: Option<u64>,
        files_done: u32,
        files_total: u32,
    },
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "code", rename_all = "camelCase")]
pub enum TransferFailure {
    Cancelled,
    Failed { detail: String },
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FailedFile {
    pub path: String,
    pub detail: String,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TransferSummary {
    pub destination: String,
    pub files: u32,
    pub skipped_links: u32,
    pub failed: Vec<FailedFile>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Progress {
    pub transferred: u64,
    pub total: Option<u64>,
    pub files_done: u32,
    pub files_total: u32,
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

const PERMISSION_BITS: u32 = 0o7777;

async fn existing_permissions(sftp: &SftpSession, remote_path: &str) -> Option<u32> {
    let metadata = sftp.metadata(remote_path.to_string()).await.ok()?;
    if metadata.is_dir() {
        return None;
    }
    metadata
        .permissions
        .map(|permissions| permissions & PERMISSION_BITS)
}

async fn upload_file(
    sftp: &SftpSession,
    local_path: &Path,
    remote_path: &str,
    replace: bool,
    cancelled: &AtomicBool,
    on_bytes: impl FnMut(u64),
) -> Result<(), TransferFailure> {
    let partial = format!("{remote_path}{PARTIAL_SUFFIX}");
    let kept_permissions = if replace {
        existing_permissions(sftp, remote_path).await
    } else {
        None
    };
    let result = async {
        let mut source = tokio::fs::File::open(local_path).await.map_err(failed)?;
        let mut target = sftp.create(partial.clone()).await.map_err(failed)?;
        copy_with_progress(&mut source, &mut target, cancelled, on_bytes).await?;
        if let Some(permissions) = kept_permissions {
            let mut attributes = FileAttributes::empty();
            attributes.permissions = Some(permissions);
            sftp.set_metadata(partial.clone(), attributes)
                .await
                .map_err(failed)?;
        }
        if replace
            && sftp
                .try_exists(remote_path.to_string())
                .await
                .unwrap_or(false)
        {
            sftp.remove_file(remote_path.to_string())
                .await
                .map_err(failed)?;
        }
        sftp.rename(partial.clone(), remote_path.to_string())
            .await
            .map_err(failed)
    }
    .await;
    if result.is_err() {
        let _ = sftp.remove_file(partial).await;
    }
    result
}

async fn download_file(
    sftp: &SftpSession,
    remote_path: &str,
    local_path: &Path,
    cancelled: &AtomicBool,
    on_bytes: impl FnMut(u64),
) -> Result<(), TransferFailure> {
    let mut partial = local_path.as_os_str().to_owned();
    partial.push(PARTIAL_SUFFIX);
    let partial = PathBuf::from(partial);
    let result = async {
        let mut source = sftp.open(remote_path.to_string()).await.map_err(failed)?;
        let mut target = tokio::fs::File::create(&partial).await.map_err(failed)?;
        copy_with_progress(&mut source, &mut target, cancelled, on_bytes).await?;
        target.sync_all().await.map_err(failed)?;
        drop(target);
        tokio::fs::rename(&partial, local_path)
            .await
            .map_err(failed)
    }
    .await;
    if result.is_err() {
        let _ = tokio::fs::remove_file(&partial).await;
    }
    result
}

enum FileJob {
    Upload { local: PathBuf, remote: String },
    Download { remote: String, local: PathBuf },
}

impl FileJob {
    fn label(&self) -> String {
        match self {
            Self::Upload { local, .. } => local.to_string_lossy().into_owned(),
            Self::Download { remote, .. } => remote.clone(),
        }
    }
}

struct PlannedFile {
    job: FileJob,
    size: u64,
}

#[derive(Default)]
struct TreePlan {
    files: Vec<PlannedFile>,
    skipped_links: u32,
}

async fn plan_local_tree(
    root: &Path,
    remote_root: &str,
) -> Result<(TreePlan, Vec<String>), TransferFailure> {
    let mut plan = TreePlan::default();
    let mut dirs = vec![remote_root.to_string()];
    let mut pending = vec![(root.to_path_buf(), remote_root.to_string())];
    while let Some((local_dir, remote_dir)) = pending.pop() {
        let mut entries = tokio::fs::read_dir(&local_dir).await.map_err(failed)?;
        while let Some(entry) = entries.next_entry().await.map_err(failed)? {
            let kind = entry.file_type().await.map_err(failed)?;
            let name = entry.file_name().to_string_lossy().into_owned();
            let remote = join(&remote_dir, &name);
            if kind.is_symlink() {
                plan.skipped_links += 1;
            } else if kind.is_dir() {
                dirs.push(remote.clone());
                pending.push((entry.path(), remote));
            } else if kind.is_file() {
                let size = entry
                    .metadata()
                    .await
                    .map(|metadata| metadata.len())
                    .unwrap_or(0);
                plan.files.push(PlannedFile {
                    job: FileJob::Upload {
                        local: entry.path(),
                        remote,
                    },
                    size,
                });
            }
        }
    }
    Ok((plan, dirs))
}

async fn plan_remote_tree(
    sftp: &SftpSession,
    remote_root: &str,
    local_root: &Path,
) -> Result<(TreePlan, Vec<PathBuf>), TransferFailure> {
    let mut plan = TreePlan::default();
    let mut dirs = vec![local_root.to_path_buf()];
    let mut pending = vec![(remote_root.to_string(), local_root.to_path_buf())];
    while let Some((remote_dir, local_dir)) = pending.pop() {
        for entry in sftp.read_dir(remote_dir.clone()).await.map_err(failed)? {
            let name = entry.file_name().to_string();
            let remote = join(&remote_dir, &name);
            let local = local_dir.join(&name);
            match entry.file_type() {
                FileType::Symlink => plan.skipped_links += 1,
                FileType::Dir => {
                    dirs.push(local.clone());
                    pending.push((remote, local));
                }
                FileType::File => plan.files.push(PlannedFile {
                    size: entry.metadata().size.unwrap_or(0),
                    job: FileJob::Download { remote, local },
                }),
                FileType::Other => {}
            }
        }
    }
    Ok((plan, dirs))
}

async fn ensure_remote_dir(sftp: &SftpSession, path: &str) -> Result<(), TransferFailure> {
    match sftp.create_dir(path.to_string()).await {
        Ok(()) => Ok(()),
        Err(error) => match sftp.metadata(path.to_string()).await {
            Ok(metadata) if metadata.is_dir() => Ok(()),
            _ => Err(failed(error)),
        },
    }
}

pub fn unique_local_path(path: &Path) -> PathBuf {
    if !path.exists() {
        return path.to_path_buf();
    }
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let parent = path.parent().map(Path::to_path_buf).unwrap_or_default();
    (1..)
        .map(|index| parent.join(format!("{name} ({index})")))
        .find(|candidate| !candidate.exists())
        .unwrap_or_else(|| path.to_path_buf())
}

async fn run_plan(
    sftp: &SftpSession,
    plan: TreePlan,
    destination: String,
    replace: bool,
    cancelled: &AtomicBool,
    mut on_progress: impl FnMut(Progress),
) -> Result<TransferSummary, TransferFailure> {
    let files_total = u32::try_from(plan.files.len()).unwrap_or(u32::MAX);
    let total: u64 = plan.files.iter().map(|file| file.size).sum();
    let mut summary = TransferSummary {
        destination,
        skipped_links: plan.skipped_links,
        ..TransferSummary::default()
    };
    let mut finished_bytes = 0u64;
    on_progress(Progress {
        transferred: 0,
        total: Some(total),
        files_done: 0,
        files_total,
    });
    for (index, file) in plan.files.into_iter().enumerate() {
        if cancelled.load(Ordering::Relaxed) {
            return Err(TransferFailure::Cancelled);
        }
        let label = file.job.label();
        let files_done = u32::try_from(index).unwrap_or(u32::MAX);
        let report = |bytes: u64| {
            on_progress(Progress {
                transferred: finished_bytes + bytes,
                total: Some(total),
                files_done,
                files_total,
            });
        };
        let result = match &file.job {
            FileJob::Upload { local, remote } => {
                upload_file(sftp, local, remote, replace, cancelled, report).await
            }
            FileJob::Download { remote, local } => {
                download_file(sftp, remote, local, cancelled, report).await
            }
        };
        match result {
            Ok(()) => summary.files += 1,
            Err(TransferFailure::Cancelled) => return Err(TransferFailure::Cancelled),
            Err(TransferFailure::Failed { detail }) => summary.failed.push(FailedFile {
                path: label,
                detail,
            }),
        }
        finished_bytes += file.size;
    }
    on_progress(Progress {
        transferred: total,
        total: Some(total),
        files_done: files_total,
        files_total,
    });
    Ok(summary)
}

pub async fn upload(
    sftp: &SftpSession,
    local_path: &str,
    remote_path: &str,
    replace: bool,
    cancelled: &AtomicBool,
    mut on_progress: impl FnMut(Progress),
) -> Result<TransferSummary, TransferFailure> {
    let local = PathBuf::from(local_path);
    let metadata = tokio::fs::metadata(&local).await.map_err(failed)?;
    if metadata.is_dir() {
        let (plan, dirs) = plan_local_tree(&local, remote_path).await?;
        for dir in &dirs {
            ensure_remote_dir(sftp, dir).await?;
        }
        return run_plan(
            sftp,
            plan,
            remote_path.to_string(),
            replace,
            cancelled,
            on_progress,
        )
        .await;
    }
    let total = metadata.len();
    upload_file(
        sftp,
        &local,
        remote_path,
        replace,
        cancelled,
        |transferred| {
            on_progress(Progress {
                transferred,
                total: Some(total),
                files_done: 0,
                files_total: 1,
            });
        },
    )
    .await?;
    Ok(TransferSummary {
        destination: remote_path.to_string(),
        files: 1,
        ..TransferSummary::default()
    })
}

pub async fn download(
    sftp: &SftpSession,
    remote_path: &str,
    local_path: &str,
    cancelled: &AtomicBool,
    mut on_progress: impl FnMut(Progress),
) -> Result<TransferSummary, TransferFailure> {
    let metadata = sftp
        .metadata(remote_path.to_string())
        .await
        .map_err(failed)?;
    if metadata.is_dir() {
        let local = unique_local_path(Path::new(local_path));
        let (plan, dirs) = plan_remote_tree(sftp, remote_path, &local).await?;
        for dir in &dirs {
            tokio::fs::create_dir_all(dir).await.map_err(failed)?;
        }
        let destination = local.to_string_lossy().into_owned();
        return run_plan(sftp, plan, destination, false, cancelled, on_progress).await;
    }
    let total = metadata.size;
    download_file(
        sftp,
        remote_path,
        Path::new(local_path),
        cancelled,
        |transferred| {
            on_progress(Progress {
                transferred,
                total,
                files_done: 0,
                files_total: 1,
            });
        },
    )
    .await?;
    Ok(TransferSummary {
        destination: local_path.to_string(),
        files: 1,
        ..TransferSummary::default()
    })
}

fn reporter(progress: Channel<TransferEvent>) -> impl FnMut(Progress) {
    move |update| {
        let _ = progress.send(TransferEvent::Progress {
            transferred: update.transferred,
            total: update.total,
            files_done: update.files_done,
            files_total: update.files_total,
        });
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
) -> Result<TransferSummary, TransferFailure> {
    let sftp = session(&ssh, &state, &session_id).await.map_err(failed)?;
    let cancelled = state.begin_transfer(&transfer_id);
    let result = upload(
        &sftp,
        &local_path,
        &remote_path,
        replace,
        &cancelled,
        reporter(progress),
    )
    .await;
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
) -> Result<TransferSummary, TransferFailure> {
    let sftp = session(&ssh, &state, &session_id).await.map_err(failed)?;
    let cancelled = state.begin_transfer(&transfer_id);
    let result = download(
        &sftp,
        &remote_path,
        &local_path,
        &cancelled,
        reporter(progress),
    )
    .await;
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
    sftp.canonicalize(".")
        .await
        .map(|path| path.to_string())
        .map_err(describe)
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
