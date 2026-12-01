import { describe, expect, it } from 'vitest';
import type { TunnelKind } from '../connections/types';
import {
  draftFromTunnel,
  duplicatePorts,
  isTunnelValid,
  parsePort,
  tunnelFromDraft,
  type TunnelDraft,
} from './TunnelFields';

const draft = (listenPort: string, targetPort = '22', host = 'localhost', kind: TunnelKind = 'local'): TunnelDraft => ({
  id: crypto.randomUUID(),
  kind,
  listenPort,
  host,
  targetPort,
});

describe('tunnel validation', () => {
  it('accepts ports from 1 to 65535 only', () => {
    expect(parsePort('1')).toBe(1);
    expect(parsePort('65535')).toBe(65535);
    for (const value of ['', '0', '65536', 'abc']) {
      expect(parsePort(value)).toBeNull();
    }
  });

  it('needs both ports and a host, except for SOCKS', () => {
    expect(isTunnelValid(draft('2222'))).toBe(true);
    expect(isTunnelValid(draft(''))).toBe(false);
    expect(isTunnelValid(draft('2222', ''))).toBe(false);
    expect(isTunnelValid(draft('2222', '22', '   '))).toBe(false);
    expect(isTunnelValid(draft('1080', '', '', 'socks'))).toBe(true);
    expect(isTunnelValid(draft('', '', '', 'socks'))).toBe(false);
  });

  it('finds ports used twice on the same side only', () => {
    expect(duplicatePorts([draft('5432'), draft('8080'), draft('5432', '1', 'h', 'socks')])).toEqual([
      { side: 'computer', port: 5432 },
    ]);
    expect(duplicatePorts([draft('8080'), draft('8080', '3000', 'localhost', 'remote')])).toEqual([]);
    expect(duplicatePorts([draft('8080', '1', 'h', 'remote'), draft('8080', '2', 'h', 'remote')])).toEqual([
      { side: 'server', port: 8080 },
    ]);
    expect(duplicatePorts([draft(''), draft('')])).toEqual([]);
  });
});

describe('tunnel drafts', () => {
  it('reads tunnels saved before tunnel types existed as local', () => {
    expect(draftFromTunnel({ id: 't', localPort: 5432, remoteHost: 'db', remotePort: 5433 })).toEqual({
      id: 't',
      kind: 'local',
      listenPort: '5432',
      host: 'db',
      targetPort: '5433',
    });
  });

  it('listens on the server port for remote tunnels', () => {
    const tunnel = tunnelFromDraft(draft('8080', '3000', ' localhost ', 'remote'));
    expect(tunnel).toMatchObject({ kind: 'remote', remotePort: 8080, localHost: 'localhost', localPort: 3000 });
    expect(draftFromTunnel(tunnel)).toMatchObject({ kind: 'remote', listenPort: '8080', host: 'localhost', targetPort: '3000' });
  });

  it('keeps only the listening port for SOCKS', () => {
    const tunnel = tunnelFromDraft(draft('1080', '99', 'ignored', 'socks'));
    expect(tunnel).toMatchObject({ kind: 'socks', localPort: 1080, remoteHost: '', remotePort: 0 });
    expect(draftFromTunnel(tunnel)).toMatchObject({ kind: 'socks', listenPort: '1080', targetPort: '' });
  });
});
