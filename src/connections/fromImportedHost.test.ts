import { describe, expect, it } from 'vitest';
import { importHosts, lastJumpName } from './fromImportedHost';
import type { Connection, ImportedHost } from './types';

const host = (alias: string, proxyJump: string | null = null): ImportedHost => ({
  alias,
  hostName: `${alias}.internal`,
  user: 'deploy',
  port: null,
  identityFile: null,
  proxyJump,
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
