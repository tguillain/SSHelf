import type { AuthMethod, Connection, Environment, Tunnel } from '../connections/types';
import type { Snippet } from '../snippets/types';

export const BACKUP_FORMAT = 'sshelf-backup';
export const BACKUP_VERSION = 1;

export type Backup = {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  connections: Connection[];
  snippets: Snippet[];
};

export type ParsedBackup =
  | { ok: true; connections: Connection[]; snippets: Snippet[] }
  | { ok: false; reason: 'notBackup' | 'newer' };

export type ImportPlan = {
  connections: Connection[];
  snippets: Snippet[];
  alreadyHere: string[];
  skippedSnippets: number;
};

const ENVIRONMENTS: Environment[] = ['prod', 'staging', 'perso'];
const AUTH_METHODS: AuthMethod[] = ['key', 'password', 'agent'];

export const buildBackup = (connections: Connection[], snippets: Snippet[], now: Date): Backup => ({
  format: BACKUP_FORMAT,
  version: BACKUP_VERSION,
  exportedAt: now.toISOString(),
  connections,
  snippets,
});

export const backupFileName = (now: Date) => {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `SSHelf backup ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isPort = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 65535;

const isTunnel = (value: unknown): value is Tunnel =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  isPort(value.localPort) &&
  typeof value.remoteHost === 'string' &&
  isPort(value.remotePort) &&
  (value.kind === undefined || value.kind === 'local' || value.kind === 'remote' || value.kind === 'socks') &&
  (value.localHost === undefined || typeof value.localHost === 'string');

const isConnection = (value: unknown): value is Connection =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.name === 'string' &&
  value.name.trim() !== '' &&
  typeof value.user === 'string' &&
  typeof value.host === 'string' &&
  value.host.trim() !== '' &&
  isPort(value.port) &&
  ENVIRONMENTS.includes(value.environment as Environment) &&
  AUTH_METHODS.includes(value.auth as AuthMethod) &&
  typeof value.keyName === 'string' &&
  (value.tunnels === undefined || (Array.isArray(value.tunnels) && value.tunnels.every(isTunnel))) &&
  (value.jumpVia === undefined || typeof value.jumpVia === 'string');

const isSnippet = (value: unknown): value is Snippet =>
  isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string' && typeof value.command === 'string';

export const parseBackup = (text: string): ParsedBackup => {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'notBackup' };
  }
  if (!isRecord(data) || data.format !== BACKUP_FORMAT || typeof data.version !== 'number') {
    return { ok: false, reason: 'notBackup' };
  }
  if (data.version > BACKUP_VERSION) {
    return { ok: false, reason: 'newer' };
  }
  const connections = Array.isArray(data.connections) ? data.connections : [];
  const snippets = Array.isArray(data.snippets) ? data.snippets : [];
  return { ok: true, connections: connections.filter(isConnection), snippets: snippets.filter(isSnippet) };
};

const nameKey = (name: string) => name.trim().toLowerCase();

/**
 * Works out what an import adds. Servers whose name already exists are left as they are;
 * new ones get fresh ids, and jump hosts are relinked to whichever copy ends up here.
 */
export const planImport = (
  existing: Connection[],
  existingSnippets: Snippet[],
  incoming: Connection[],
  incomingSnippets: Snippet[],
  newId: () => string,
): ImportPlan => {
  const existingByName = new Map(existing.map((connection) => [nameKey(connection.name), connection]));
  const idMap = new Map<string, string>();
  const alreadyHere: string[] = [];
  const fresh: Connection[] = [];
  const freshNames = new Set<string>();

  for (const connection of incoming) {
    const key = nameKey(connection.name);
    const match = existingByName.get(key);
    if (match) {
      idMap.set(connection.id, match.id);
      alreadyHere.push(match.name);
    } else if (!freshNames.has(key)) {
      const id = newId();
      idMap.set(connection.id, id);
      freshNames.add(key);
      fresh.push({ ...connection, id });
    }
  }

  const connections = fresh.map((connection) => {
    const jumpVia = connection.jumpVia === undefined ? undefined : idMap.get(connection.jumpVia);
    return { ...connection, jumpVia };
  });

  const knownSnippets = new Set(existingSnippets.map((snippet) => `${snippet.name}\n${snippet.command}`));
  const snippets: Snippet[] = [];
  for (const snippet of incomingSnippets) {
    const key = `${snippet.name}\n${snippet.command}`;
    if (!knownSnippets.has(key)) {
      knownSnippets.add(key);
      snippets.push({ ...snippet, id: newId() });
    }
  }

  return { connections, snippets, alreadyHere, skippedSnippets: incomingSnippets.length - snippets.length };
};

/** Key files the added servers expect in ~/.ssh but this computer doesn't have, with who uses them. */
export const missingKeys = (connections: Connection[], privateKeys: string[]) => {
  const available = new Set(privateKeys);
  const missing = new Map<string, string[]>();
  for (const connection of connections) {
    if (connection.auth === 'key' && connection.keyName !== '' && !available.has(connection.keyName)) {
      missing.set(connection.keyName, [...(missing.get(connection.keyName) ?? []), connection.name]);
    }
  }
  return [...missing].map(([keyName, servers]) => ({ keyName, servers }));
};
