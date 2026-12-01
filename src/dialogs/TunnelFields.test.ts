import { describe, expect, it } from 'vitest';
import { duplicateLocalPorts, isTunnelValid, parsePort, type TunnelDraft } from './TunnelFields';

const draft = (localPort: string, remotePort = '22', remoteHost = 'localhost'): TunnelDraft => ({
  id: crypto.randomUUID(),
  localPort,
  remoteHost,
  remotePort,
});

describe('tunnel validation', () => {
  it('accepts ports from 1 to 65535 only', () => {
    expect(parsePort('1')).toBe(1);
    expect(parsePort('65535')).toBe(65535);
    for (const value of ['', '0', '65536', 'abc']) {
      expect(parsePort(value)).toBeNull();
    }
  });

  it('needs both ports and a host', () => {
    expect(isTunnelValid(draft('2222'))).toBe(true);
    expect(isTunnelValid(draft(''))).toBe(false);
    expect(isTunnelValid(draft('2222', ''))).toBe(false);
    expect(isTunnelValid(draft('2222', '22', '   '))).toBe(false);
  });

  it('finds local ports used by more than one tunnel', () => {
    expect([...duplicateLocalPorts([draft('5432'), draft('8080'), draft('5432')])]).toEqual([5432]);
    expect(duplicateLocalPorts([draft('5432'), draft('8080')]).size).toBe(0);
    expect(duplicateLocalPorts([draft(''), draft('')]).size).toBe(0);
  });
});
