import { describe, expect, it } from 'vitest';
import type { Connection } from '../connections/types';
import { backupFileName, buildBackup, missingKeys, parseBackup, planImport } from './backup';

const server = (id: string, name: string, overrides: Partial<Connection> = {}): Connection => ({
  id,
  name,
  user: 'deploy',
  host: `${name}.example.com`,
  port: 22,
  environment: 'perso',
  auth: 'key',
  keyName: 'id_ed25519',
  ...overrides,
});

const counter = () => {
  let next = 0;
  return () => `new-${(next += 1)}`;
};

describe('backup file', () => {
  it('round-trips servers, tunnels and snippets', () => {
    const connections = [
      server('a', 'web-01', { tunnels: [{ id: 't', kind: 'socks', localPort: 1080, localHost: 'localhost', remoteHost: '', remotePort: 0 }] }),
      server('b', 'db', { jumpVia: 'a', environment: 'prod', auth: 'password' }),
    ];
    const snippets = [{ id: 's', name: 'Logs', command: 'tail -f log' }];
    const text = JSON.stringify(buildBackup(connections, snippets, new Date('2026-12-03T10:00:00Z')));
    expect(parseBackup(text)).toEqual({ ok: true, connections, snippets });
  });

  it('never contains anything secret-looking', () => {
    const text = JSON.stringify(buildBackup([server('a', 'web-01', { auth: 'password' })], [], new Date()));
    expect(text).not.toMatch(/password"\s*:|passphrase|secret/i);
  });

  it('refuses files that are not backups, and backups from a newer SSHelf', () => {
    expect(parseBackup('not json')).toEqual({ ok: false, reason: 'notBackup' });
    expect(parseBackup('[]')).toEqual({ ok: false, reason: 'notBackup' });
    expect(parseBackup('{"format":"other","version":1}')).toEqual({ ok: false, reason: 'notBackup' });
    expect(parseBackup('{"format":"sshelf-backup","version":2}')).toEqual({ ok: false, reason: 'newer' });
  });

  it('drops malformed entries but keeps the good ones', () => {
    const text = JSON.stringify({
      format: 'sshelf-backup',
      version: 1,
      connections: [server('a', 'ok'), { id: 'b', name: 'no host' }, server('c', 'bad port', { port: 70000 })],
      snippets: [{ id: 's', name: 'n', command: 'c' }, { id: 1 }],
    });
    const parsed = parseBackup(text);
    expect(parsed.ok && parsed.connections.map((connection) => connection.name)).toEqual(['ok']);
    expect(parsed.ok && parsed.snippets).toHaveLength(1);
  });

  it('suggests a dated file name', () => {
    expect(backupFileName(new Date(2026, 11, 3))).toBe('SSHelf backup 2026-12-03.json');
  });
});

describe('import plan', () => {
  it('adds new servers with fresh ids and leaves existing names alone', () => {
    const existing = [server('local-vps', 'VPS Hostinger')];
    const incoming = [server('x', 'vps hostinger', { host: 'elsewhere' }), server('y', 'web-01')];
    const plan = planImport(existing, [], incoming, [], counter());
    expect(plan.alreadyHere).toEqual(['VPS Hostinger']);
    expect(plan.connections).toEqual([{ ...incoming[1], id: 'new-1', jumpVia: undefined }]);
  });

  it('relinks jump hosts to the copy that ends up here', () => {
    const existing = [server('local-bastion', 'bastion')];
    const incoming = [
      server('b', 'bastion'),
      server('j', 'jump-2'),
      server('w', 'web', { jumpVia: 'b' }),
      server('d', 'db', { jumpVia: 'j' }),
      server('o', 'orphan', { jumpVia: 'missing' }),
    ];
    const plan = planImport(existing, [], incoming, [], counter());
    const byName = new Map(plan.connections.map((connection) => [connection.name, connection]));
    expect(byName.get('web')?.jumpVia).toBe('local-bastion');
    expect(byName.get('db')?.jumpVia).toBe(byName.get('jump-2')?.id);
    expect(byName.get('orphan')?.jumpVia).toBeUndefined();
  });

  it('skips snippets that are already here and duplicates inside the file', () => {
    const plan = planImport(
      [],
      [{ id: '1', name: 'Logs', command: 'tail -f log' }],
      [],
      [
        { id: 'a', name: 'Logs', command: 'tail -f log' },
        { id: 'b', name: 'Disk', command: 'df -h' },
        { id: 'c', name: 'Disk', command: 'df -h' },
      ],
      counter(),
    );
    expect(plan.snippets).toEqual([{ id: 'new-1', name: 'Disk', command: 'df -h' }]);
    expect(plan.skippedSnippets).toBe(2);
  });
});

describe('missing keys', () => {
  it('lists key files the added servers need but this computer lacks', () => {
    const connections = [
      server('a', 'web-02', { keyName: 'id_work' }),
      server('b', 'web-03', { keyName: 'id_work' }),
      server('c', 'vps'),
      server('d', 'pw', { auth: 'password', keyName: 'id_gone' }),
    ];
    expect(missingKeys(connections, ['id_ed25519'])).toEqual([{ keyName: 'id_work', servers: ['web-02', 'web-03'] }]);
  });
});
