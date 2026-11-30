use std::collections::HashMap;
use std::fmt::Display;
use std::sync::{Arc, Mutex, PoisonError};

use russh::client::Handle;
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::FileType;
use serde::Serialize;
use tauri::State;

use super::handler::ClientHandler;
use super::session::SshState;

const SUBSYSTEM: &str = "sftp";

#[derive(Default)]
pub struct SftpState {
    sessions: Mutex<HashMap<String, Arc<SftpSession>>>,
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
