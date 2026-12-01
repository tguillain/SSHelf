import { describe, expect, it } from 'vitest';
import { canJumpThrough, resolveRoute } from './route';
import type { Connection } from './types';

const server = (id: string, jumpVia?: string): Connection => ({
  id,
  name: id,
  user: 'u',
  host: `${id}.example.com`,
  port: 22,
  environment: 'perso',
  auth: 'key',
  keyName: 'id_ed25519',
  jumpVia,
});

const byId = (...servers: Connection[]) => new Map(servers.map((entry) => [entry.id, entry]));

describe('routes through jump hosts', () => {
  it('connects directly without a jump host', () => {
    expect(resolveRoute(server('web'), byId(server('web')))).toEqual({ ok: true, route: [] });
  });

  it('lists jump hosts from the one reached first to the last one', () => {
    const all = byId(server('edge'), server('bastion', 'edge'), server('web', 'bastion'));
    const result = resolveRoute(all.get('web') as Connection, all);
    expect(result.ok && result.route.map((hop) => hop.id)).toEqual(['edge', 'bastion']);
  });

  it('reports a jump host that was deleted', () => {
    const web = server('web', 'gone');
    expect(resolveRoute(web, byId(web))).toEqual({ ok: false, problem: 'missing', name: 'web' });
  });

  it('refuses loops', () => {
    const all = byId(server('a', 'b'), server('b', 'a'));
    expect(resolveRoute(all.get('a') as Connection, all)).toMatchObject({ ok: false, problem: 'loop' });
  });

  it('only offers jump hosts that would not create a loop', () => {
    const all = byId(server('edge'), server('bastion', 'edge'), server('web', 'bastion'));
    expect(canJumpThrough('web', all.get('bastion') as Connection, all)).toBe(true);
    expect(canJumpThrough('edge', all.get('web') as Connection, all)).toBe(false);
    expect(canJumpThrough('web', all.get('web') as Connection, all)).toBe(false);
  });
});
