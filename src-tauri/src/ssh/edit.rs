use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use russh_sftp::client::SftpSession;
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::mpsc;

use super::session::SshState;
use super::sftp::{download, session, upload, Progress, SftpState, TransferFailure};

const POLL_INTERVAL: Duration = Duration::from_millis(700);
const SETTLE_DELAY: Duration = Duration::from_millis(300);
const STALE_AFTER: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const EDITS_FOLDER: &str = "edits";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum EditEvent {
    Saving,
    Saved { at: u64 },
    Conflict,
    Reloaded,
    Failed { detail: String },
    Disconnected { local_path: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EditCommand {
    SendMine,
    KeepServer,
    Stop,
    Disconnect,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EditEnd {
    StoppedByUser,
    Disconnected,
}

struct EditHandle {
    session_id: String,
    commands: mpsc::UnboundedSender<EditCommand>,
}

#[derive(Default)]
pub struct EditState {
    edits: Mutex<HashMap<String, EditHandle>>,
}

impl EditState {
    fn send(&self, edit_id: &str, command: EditCommand) {
        if let Some(edit) = self
            .edits
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(edit_id)
        {
            let _ = edit.commands.send(command);
        }
    }

    fn forget(&self, edit_id: &str) {
        self.edits
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(edit_id);
    }

    pub fn disconnect_session(&self, session_id: &str) {
        let edits = self.edits.lock().unwrap_or_else(PoisonError::into_inner);
        for edit in edits.values().filter(|edit| edit.session_id == session_id) {
            let _ = edit.commands.send(EditCommand::Disconnect);
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RemoteStamp {
    pub modified: Option<u32>,
    pub size: Option<u64>,
}

pub async fn remote_stamp(sftp: &SftpSession, remote_path: &str) -> Result<RemoteStamp, String> {
    let metadata = sftp
        .metadata(remote_path.to_string())
        .await
        .map_err(|error| error.to_string())?;
    Ok(RemoteStamp {
        modified: metadata.mtime,
        size: metadata.size,
    })
}

fn local_modified(path: &Path) -> Option<SystemTime> {
    std::fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .ok()
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn transfer_detail(failure: TransferFailure) -> String {
    match failure {
        TransferFailure::Cancelled => "cancelled".to_string(),
        TransferFailure::Failed { detail } => detail,
    }
}

pub struct EditSync {
    pub sftp: Arc<SftpSession>,
    pub remote_path: String,
    pub local_path: PathBuf,
    pub stamp: RemoteStamp,
}

impl EditSync {
    pub async fn send(&mut self) -> Result<(), String> {
        let running = AtomicBool::new(false);
        upload(
            &self.sftp,
            &self.local_path.to_string_lossy(),
            &self.remote_path,
            true,
            &running,
            |_: Progress| {},
        )
        .await
        .map_err(transfer_detail)?;
        self.stamp = remote_stamp(&self.sftp, &self.remote_path).await?;
        Ok(())
    }

    pub async fn reload(&mut self) -> Result<(), String> {
        let running = AtomicBool::new(false);
        download(
            &self.sftp,
            &self.remote_path,
            &self.local_path.to_string_lossy(),
            &running,
            |_: Progress| {},
        )
        .await
        .map_err(transfer_detail)?;
        self.stamp = remote_stamp(&self.sftp, &self.remote_path).await?;
        Ok(())
    }

    pub async fn changed_on_server(&self) -> Result<bool, String> {
        Ok(remote_stamp(&self.sftp, &self.remote_path).await? != self.stamp)
    }
}

async fn send_and_report(sync: &mut EditSync, events: &Channel<EditEvent>) {
    let _ = events.send(EditEvent::Saving);
    let event = match sync.send().await {
        Ok(()) => EditEvent::Saved { at: now_millis() },
        Err(detail) => EditEvent::Failed { detail },
    };
    let _ = events.send(event);
}

async fn watch(
    mut sync: EditSync,
    mut commands: mpsc::UnboundedReceiver<EditCommand>,
    events: Channel<EditEvent>,
) -> EditEnd {
    let mut last_seen = local_modified(&sync.local_path);
    let mut is_conflicted = false;
    loop {
        tokio::select! {
            command = commands.recv() => match command {
                Some(EditCommand::SendMine) if is_conflicted => {
                    is_conflicted = false;
                    send_and_report(&mut sync, &events).await;
                }
                Some(EditCommand::KeepServer) if is_conflicted => {
                    is_conflicted = false;
                    match sync.reload().await {
                        Ok(()) => {
                            last_seen = local_modified(&sync.local_path);
                            let _ = events.send(EditEvent::Reloaded);
                        }
                        Err(detail) => {
                            let _ = events.send(EditEvent::Failed { detail });
                        }
                    }
                }
                Some(EditCommand::SendMine | EditCommand::KeepServer) => {}
                Some(EditCommand::Stop) => return EditEnd::StoppedByUser,
                Some(EditCommand::Disconnect) | None => return EditEnd::Disconnected,
            },
            () = tokio::time::sleep(POLL_INTERVAL) => {
                let modified = local_modified(&sync.local_path);
                if modified.is_none() || modified == last_seen {
                    continue;
                }
                tokio::time::sleep(SETTLE_DELAY).await;
                let settled = local_modified(&sync.local_path);
                if settled != modified {
                    continue;
                }
                last_seen = settled;
                if is_conflicted {
                    continue;
                }
                match sync.changed_on_server().await {
                    Ok(true) => {
                        is_conflicted = true;
                        let _ = events.send(EditEvent::Conflict);
                    }
                    Ok(false) => send_and_report(&mut sync, &events).await,
                    Err(detail) => {
                        let _ = events.send(EditEvent::Failed { detail });
                    }
                }
            }
        }
    }
}

pub fn edits_root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map(|dir| dir.join(EDITS_FOLDER))
        .map_err(|error| error.to_string())
}

pub fn clean_stale_edits(root: &Path) {
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let is_stale = entry
            .metadata()
            .and_then(|metadata| metadata.modified())
            .ok()
            .and_then(|modified| modified.elapsed().ok())
            .is_some_and(|age| age > STALE_AFTER);
        if is_stale {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn sftp_edit_open(
    app: AppHandle,
    ssh: State<'_, SshState>,
    sftp_state: State<'_, SftpState>,
    edits: State<'_, EditState>,
    session_id: String,
    edit_id: String,
    remote_path: String,
    editor: Option<String>,
    events: Channel<EditEvent>,
) -> Result<String, String> {
    let sftp = session(&ssh, &sftp_state, &session_id).await?;
    let name = remote_path
        .rsplit('/')
        .find(|part| !part.is_empty())
        .unwrap_or("file")
        .to_string();
    let folder = edits_root(&app)?.join(&edit_id);
    std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let local_path = folder.join(&name);

    let stamp = remote_stamp(&sftp, &remote_path).await?;
    let mut sync = EditSync {
        sftp,
        remote_path,
        local_path: local_path.clone(),
        stamp,
    };
    if let Err(detail) = sync.reload().await {
        let _ = std::fs::remove_dir_all(&folder);
        return Err(detail);
    }
    let editor = editor.filter(|name| !name.trim().is_empty());
    if let Err(error) = app.opener().open_path(local_path.to_string_lossy(), editor) {
        let _ = std::fs::remove_dir_all(&folder);
        return Err(error.to_string());
    }

    let (commands, receiver) = mpsc::unbounded_channel();
    edits
        .edits
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .insert(
            edit_id.clone(),
            EditHandle {
                session_id,
                commands,
            },
        );
    let shown_path = local_path.to_string_lossy().into_owned();
    tauri::async_runtime::spawn(async move {
        let end = watch(sync, receiver, events.clone()).await;
        app.state::<EditState>().forget(&edit_id);
        if end == EditEnd::StoppedByUser {
            let _ = std::fs::remove_dir_all(&folder);
        } else {
            let _ = events.send(EditEvent::Disconnected {
                local_path: shown_path,
            });
        }
    });
    Ok(local_path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn sftp_edit_resolve(edits: State<'_, EditState>, edit_id: String, send_mine: bool) {
    let command = if send_mine {
        EditCommand::SendMine
    } else {
        EditCommand::KeepServer
    };
    edits.send(&edit_id, command);
}

#[tauri::command]
pub fn sftp_edit_stop(edits: State<'_, EditState>, edit_id: String) {
    edits.send(&edit_id, EditCommand::Stop);
}
