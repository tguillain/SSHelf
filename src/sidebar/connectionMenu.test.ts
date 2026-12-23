import { describe, expect, it, vi } from 'vitest';
import type { Connection } from '../connections/types';
import { en } from '../i18n/en';
import { connectionMenu } from './connectionMenu';

const connection: Connection = {
  id: 'web',
  name: 'web',
  user: 'deploy',
  host: 'web.example.com',
  port: 22,
  environment: 'prod',
  auth: 'key',
  keyName: 'id_ed25519',
};

const tunnel = { id: 'db', localPort: 5432, remoteHost: 'localhost', remotePort: 5432 };

const labels = (tunnels: Connection['tunnels'], tunnelStatus: 'on' | 'failed' | null) =>
  connectionMenu({
    connection: { ...connection, tunnels },
    tunnelStatus,
    messages: en,
    onOpen: vi.fn(),
    onOpenNew: vi.fn(),
    onToggleTunnels: vi.fn(),
    onEdit: vi.fn(),
    onDuplicate: vi.fn(),
    onDelete: vi.fn(),
  }).flatMap((item) => (item.kind === 'action' ? [item.label] : []));

describe('server menu', () => {
  it('offers the tunnels only to a server that has some', () => {
    expect(labels([], null)).toEqual(['Connect', 'New session', 'Edit…', 'Duplicate', 'Delete…']);
    expect(labels([tunnel], null)).toContain('Start tunnels');
  });

  it('stops running tunnels and starts failed ones again', () => {
    expect(labels([tunnel], 'on')).toContain('Stop tunnels');
    expect(labels([tunnel], 'failed')).toContain('Start tunnels');
  });
});
