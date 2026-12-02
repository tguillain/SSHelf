import { describe, expect, it } from 'vitest';
import { importHosts, lastJumpName, summarizeImport, tunnelsFrom } from './fromImportedHost';
import type { Connection, ImportedHost } from './types';

const host = (alias: string, proxyJump: string | null = null): ImportedHost => ({
  alias,
  hostName: `${alias}.internal`,
  user: 'deploy',
  port: null,
  identityFile: null,
  proxyJump,
  forwards: [],
  skippedForwards: 0,
});

const saved = (name: string): Connection => ({
  id: `saved-${name}`,
  name,
  user: 'admin',
  host: `${name}.example.com`,
  port: 22,
  environment: 'perso',
  auth: 'agent',
  keyName: 'id_ed25519',
});

describe('importing ProxyJump', () => {
  it('reads the server right before the target', () => {
    expect(lastJumpName('bastion')).toBe('bastion');
    expect(lastJumpName('admin@bastion:2222')).toBe('bastion');
    expect(lastJumpName('edge, bastion')).toBe('bastion');
    expect(lastJumpName('none')).toBeNull();
    expect(lastJumpName(null)).toBeNull();
  });

  it('links to an imported server with that name', () => {
    const [bastion, web] = importHosts([host('bastion'), host('web', 'bastion')], []);
    expect(web.jumpVia).toBe(bastion.id);
    expect(bastion.jumpVia).toBeUndefined();
  });

  it('links to an already saved server, matching names without case', () => {
    const [web] = importHosts([host('web', 'Bastion')], [saved('bastion')]);
    expect(web.jumpVia).toBe('saved-bastion');
  });

  it('skips servers that are already saved, and leaves unknown jump hosts unlinked', () => {
    const imported = importHosts([host('bastion'), host('db', 'nowhere')], [saved('bastion')]);
    expect(imported.map((connection) => connection.name)).toEqual(['db']);
    expect(imported[0].jumpVia).toBeUndefined();
  });
});

describe('importing forwards', () => {
  const withForwards = (alias: string, forwards: ImportedHost['forwards'], skippedForwards = 0): ImportedHost => ({
    ...host(alias),
    forwards,
    skippedForwards,
  });

  it('turns each kind of forward into the matching tunnel', () => {
    const { tunnels } = tunnelsFrom([
      { kind: 'local', listenPort: 5432, host: 'localhost', port: 5432, askedPublic: false },
      { kind: 'remote', listenPort: 8080, host: 'localhost', port: 3000, askedPublic: false },
      { kind: 'socks', listenPort: 1080, host: '', port: 0, askedPublic: true },
    ]);
    expect(tunnels).toMatchObject([
      { kind: 'local', localPort: 5432, remoteHost: 'localhost', remotePort: 5432 },
      { kind: 'remote', remotePort: 8080, localHost: 'localhost', localPort: 3000 },
      { kind: 'socks', localPort: 1080 },
    ]);
  });

  it('keeps the first of two forwards on the same port and side', () => {
    const { tunnels, duplicates } = tunnelsFrom([
      { kind: 'local', listenPort: 5432, host: 'a', port: 1, askedPublic: false },
      { kind: 'socks', listenPort: 5432, host: '', port: 0, askedPublic: false },
      { kind: 'remote', listenPort: 5432, host: 'b', port: 2, askedPublic: false },
    ]);
    expect(tunnels.map((tunnel) => tunnel.kind)).toEqual(['local', 'remote']);
    expect(duplicates).toBe(1);
  });

  it('summarises only the hosts that were added', () => {
    const hosts = [
      withForwards('db', [{ kind: 'local', listenPort: 5432, host: 'localhost', port: 5432, askedPublic: true }], 1),
      withForwards('old', [{ kind: 'socks', listenPort: 1080, host: '', port: 0, askedPublic: true }], 3),
    ];
    const added = importHosts(hosts, [saved('old')]);
    expect(added.map((connection) => connection.name)).toEqual(['db']);
    expect(summarizeImport(hosts, added)).toEqual({ hosts: 1, tunnels: 1, skippedForwards: 1, madeLocal: 1 });
  });
});
