import { Channel, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Connection, ImportedHost } from './connections/types';
import type { BackendMessage } from './i18n/backendMessage';
import type { Locale } from './i18n/types';

export const loadConnections = () => invoke<Connection[]>('load_connections');

export const saveConnections = (connections: Connection[]) =>
  invoke<void>('save_connections', { connections });

export const importSshConfig = () => invoke<ImportedHost[]>('import_ssh_config');

export const listPrivateKeys = () => invoke<string[]>('list_private_keys');

export const writeBackup = (path: string, contents: string) => invoke<void>('write_backup', { path, contents });

export const readBackup = (path: string) => invoke<string>('read_backup', { path });

export const writeOutput = (path: string, contents: string) => invoke<void>('write_output', { path, contents });

export const appendOutput = (path: string, contents: string) => invoke<void>('append_output', { path, contents });

export const setMenuLocale = (locale: Locale) => invoke<void>('set_menu_locale', { locale });

export const onOpenSettings = (handler: () => void) => listen('open-settings', handler);

export const openSettingsWindow = (tab: string, title: string) => invoke<void>('open_settings_window', { tab, title });

export type SessionEvent =
  | { kind: 'progress'; message: BackendMessage }
  | { kind: 'hostKeyPrompt'; host: string; port: number; algorithm: string; fingerprint: string; knownAlgorithms: string[] | null }
  | { kind: 'authPrompt'; server: string; name: string; instructions: string; questions: AuthQuestion[] }
  | { kind: 'closed'; reason: BackendMessage };

export type AuthQuestion = {
  text: string;
  echo: boolean;
};

export type ConnectErrorCode =
  | 'passwordRequired'
  | 'passphraseRequired'
  | 'authFailed'
  | 'hostKeyRejected'
  | 'hostKeyChanged'
  | 'timeout'
  | 'network'
  | 'agent'
  | 'key'
  | 'protocol'
  | 'cancelled';

export type ConnectError = {
  code: ConnectErrorCode;
  message: BackendMessage;
  connectionId?: string;
};

export type HopSecret = {
  connectionId: string;
  value: string;
  remember: boolean;
};

export type ConnectRequest = {
  sessionId: string;
  connection: Connection;
  route: Connection[];
  secrets: HopSecret[];
  cols: number;
  rows: number;
};

const isConnectError = (value: unknown): value is ConnectError =>
  typeof value === 'object' && value !== null && 'code' in value && 'message' in value;

export const toConnectError = (error: unknown): ConnectError =>
  isConnectError(error) ? error : { code: 'protocol', message: { key: 'protocolError', detail: String(error) } };

export const sshConnect = (request: ConnectRequest, events: Channel<SessionEvent>, output: Channel<ArrayBuffer>) =>
  invoke<void>('ssh_connect', { request, events, output });

export const sshWrite = (sessionId: string, data: string) => invoke<void>('ssh_write', { sessionId, data });

export const sshResize = (sessionId: string, cols: number, rows: number) =>
  invoke<void>('ssh_resize', { sessionId, cols, rows });

export const sshClose = (sessionId: string) => invoke<void>('ssh_close', { sessionId });

export const sshAnswerHostKey = (sessionId: string, accept: boolean) =>
  invoke<void>('ssh_answer_host_key', { sessionId, accept });

export const sshAnswerAuthPrompt = (sessionId: string, answers: string[] | null) =>
  invoke<void>('ssh_answer_auth_prompt', { sessionId, answers });

export type ForwardStatus = {
  tunnelId: string;
  port: number;
  error: BackendMessage | null;
};

export type TunnelStartRequest = {
  connection: Connection;
  route: Connection[];
  secrets: HopSecret[];
};

export const tunnelHostKeySessionId = (connectionId: string) => `tunnel:${connectionId}`;

export const tunnelStart = (request: TunnelStartRequest, events: Channel<SessionEvent>) =>
  invoke<ForwardStatus[]>('tunnel_start', { request, events });

export const tunnelStop = (connectionId: string) => invoke<void>('tunnel_stop', { connectionId });

export type RemoteEntryKind = 'dir' | 'file' | 'other';

export type RemoteEntry = {
  name: string;
  path: string;
  kind: RemoteEntryKind;
  isLink: boolean;
  size: number | null;
  modified: number | null;
};

export const sftpHome = (sessionId: string) => invoke<string>('sftp_home', { sessionId });

export const sftpList = (sessionId: string, path: string) => invoke<RemoteEntry[]>('sftp_list', { sessionId, path });

export const sftpCreateDir = (sessionId: string, path: string) => invoke<void>('sftp_create_dir', { sessionId, path });

export const sftpRename = (sessionId: string, from: string, to: string) =>
  invoke<void>('sftp_rename', { sessionId, from, to });

export const sftpDelete = (sessionId: string, path: string, isDir: boolean) =>
  invoke<void>('sftp_delete', { sessionId, path, isDir });

export type TransferEvent = {
  kind: 'progress';
  transferred: number;
  total: number | null;
  filesDone: number;
  filesTotal: number;
};

export type TransferProgress = Omit<TransferEvent, 'kind'>;

export type TransferSummary = {
  destination: string;
  files: number;
  skippedLinks: number;
  failed: { path: string; detail: string }[];
};

export type TransferFailure = { code: 'cancelled' } | { code: 'failed'; detail: string };

const isTransferFailure = (value: unknown): value is TransferFailure =>
  typeof value === 'object' && value !== null && 'code' in value;

export const toTransferFailure = (error: unknown): TransferFailure =>
  isTransferFailure(error) ? error : { code: 'failed', detail: String(error) };

const progressChannel = (onProgress: (progress: TransferProgress) => void) => {
  const channel = new Channel<TransferEvent>();
  channel.onmessage = ({ kind: _kind, ...progress }) => onProgress(progress);
  return channel;
};

export const sftpUpload = (
  request: { sessionId: string; transferId: string; localPath: string; remotePath: string; replace: boolean },
  onProgress: (progress: TransferProgress) => void,
) => invoke<TransferSummary>('sftp_upload', { ...request, progress: progressChannel(onProgress) });

export const sftpDownload = (
  request: { sessionId: string; transferId: string; remotePath: string; localPath: string },
  onProgress: (progress: TransferProgress) => void,
) => invoke<TransferSummary>('sftp_download', { ...request, progress: progressChannel(onProgress) });

export const sftpCancel = (transferId: string) => invoke<void>('sftp_cancel', { transferId });

export type EditEvent =
  | { kind: 'saving' }
  | { kind: 'saved'; at: number }
  | { kind: 'conflict' }
  | { kind: 'reloaded' }
  | { kind: 'failed'; detail: string }
  | { kind: 'disconnected'; localPath: string };

export const sftpEditOpen = (
  request: { sessionId: string; editId: string; remotePath: string; editor: string | null },
  onEvent: (event: EditEvent) => void,
) => {
  const events = new Channel<EditEvent>();
  events.onmessage = onEvent;
  return invoke<string>('sftp_edit_open', { ...request, events });
};

export const sftpEditResolve = (editId: string, sendMine: boolean) =>
  invoke<void>('sftp_edit_resolve', { editId, sendMine });

export const sftpEditStop = (editId: string) => invoke<void>('sftp_edit_stop', { editId });
