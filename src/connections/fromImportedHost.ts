import type { Connection, ImportedHost } from './types';

const keyNameFromPath = (path: string) => path.split(/[\\/]/).pop() ?? path;

export const fromImportedHost = (host: ImportedHost): Connection => ({
  id: crypto.randomUUID(),
  name: host.alias,
  user: host.user ?? 'root',
  host: host.hostName ?? host.alias,
  port: host.port ?? 22,
  environment: 'perso',
  auth: host.identityFile ? 'key' : 'agent',
  keyName: host.identityFile ? keyNameFromPath(host.identityFile) : 'id_ed25519',
  tunnels: [],
});

export const lastJumpName = (proxyJump: string | null): string | null => {
  if (!proxyJump || proxyJump.trim().toLowerCase() === 'none') {
    return null;
  }
  const last = proxyJump.split(',').pop()?.trim() ?? '';
  const withoutUser = last.includes('@') ? last.slice(last.lastIndexOf('@') + 1) : last;
  const name = withoutUser.replace(/:\d+$/, '');
  return name === '' ? null : name;
};

export const importHosts = (hosts: ImportedHost[], existing: Connection[]): Connection[] => {
  const known = new Map(existing.map((connection) => [connection.name.toLowerCase(), connection]));
  const fresh = hosts
    .filter((host) => !known.has(host.alias.toLowerCase()))
    .map((host) => ({ host, connection: fromImportedHost(host) }));
  const byName = new Map(known);
  for (const { connection } of fresh) {
    byName.set(connection.name.toLowerCase(), connection);
  }
  return fresh.map(({ host, connection }) => {
    const jumpName = lastJumpName(host.proxyJump);
    const jump = jumpName ? byName.get(jumpName.toLowerCase()) : undefined;
    return jump && jump.id !== connection.id ? { ...connection, jumpVia: jump.id } : connection;
  });
};
