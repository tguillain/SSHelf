import { listenSide } from './tunnelSide';
import type { Connection, ImportedForward, ImportedHost, Tunnel } from './types';

const keyNameFromPath = (path: string) => path.split(/[\\/]/).pop() ?? path;

const tunnelFrom = (forward: ImportedForward): Tunnel => {
  const id = crypto.randomUUID();
  switch (forward.kind) {
    case 'remote':
      return { id, kind: 'remote', localPort: forward.port, localHost: forward.host, remoteHost: '', remotePort: forward.listenPort };
    case 'socks':
      return { id, kind: 'socks', localPort: forward.listenPort, localHost: 'localhost', remoteHost: '', remotePort: 0 };
    case 'local':
      return { id, kind: 'local', localPort: forward.listenPort, localHost: 'localhost', remoteHost: forward.host, remotePort: forward.port };
  }
};

/** Turns forward lines into tunnels, keeping the first one when two listen on the same port and side. */
export const tunnelsFrom = (forwards: ImportedForward[]) => {
  const taken = new Set<string>();
  const tunnels: Tunnel[] = [];
  for (const forward of forwards) {
    const key = `${listenSide(forward.kind)}:${forward.listenPort}`;
    if (!taken.has(key)) {
      taken.add(key);
      tunnels.push(tunnelFrom(forward));
    }
  }
  return { tunnels, duplicates: forwards.length - tunnels.length };
};

export const fromImportedHost = (host: ImportedHost): Connection => ({
  id: crypto.randomUUID(),
  name: host.alias,
  user: host.user ?? 'root',
  host: host.hostName ?? host.alias,
  port: host.port ?? 22,
  environment: 'perso',
  auth: host.identityFile ? 'key' : 'agent',
  keyName: host.identityFile ? keyNameFromPath(host.identityFile) : 'id_ed25519',
  tunnels: tunnelsFrom(host.forwards ?? []).tunnels,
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

export type ImportSummary = {
  hosts: number;
  tunnels: number;
  skippedForwards: number;
  madeLocal: number;
};

/** What the import message reports for the hosts that were actually added. */
export const summarizeImport = (hosts: ImportedHost[], added: Connection[]): ImportSummary => {
  const addedNames = new Set(added.map((connection) => connection.name.toLowerCase()));
  const imported = hosts.filter((host) => addedNames.has(host.alias.toLowerCase()));
  return {
    hosts: added.length,
    tunnels: added.reduce((total, connection) => total + (connection.tunnels?.length ?? 0), 0),
    skippedForwards: imported.reduce(
      (total, host) => total + (host.skippedForwards ?? 0) + tunnelsFrom(host.forwards ?? []).duplicates,
      0,
    ),
    madeLocal: imported.reduce(
      (total, host) => total + (host.forwards ?? []).filter((forward) => forward.askedPublic).length,
      0,
    ),
  };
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
