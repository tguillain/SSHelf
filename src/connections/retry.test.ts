import { describe, expect, it } from 'vitest';
import { isDropped, RETRY_DELAYS_MS, retryDelay } from './retry';

describe('reconnection', () => {
  it('retries after 2, 5 and 15 seconds, then gives up', () => {
    expect([1, 2, 3].map(retryDelay)).toEqual(RETRY_DELAYS_MS);
    expect(RETRY_DELAYS_MS).toEqual([2_000, 5_000, 15_000]);
    expect(retryDelay(4)).toBeNull();
  });

  it('retries when the connection dropped or the network failed', () => {
    expect(isDropped({ key: 'connectionLost' })).toBe(true);
    expect(isDropped({ key: 'closedByServer' })).toBe(true);
    expect(isDropped({ key: 'networkError', detail: 'Network is unreachable' })).toBe(true);
    expect(isDropped({ key: 'tcpTimeout', host: 'vps', port: 22 })).toBe(true);
  });

  it('never retries what a retry cannot fix', () => {
    expect(isDropped({ key: 'tunnelsStopped' })).toBe(false);
    expect(isDropped({ key: 'passwordRejected' })).toBe(false);
    expect(isDropped({ key: 'hostKeyChanged', host: 'example.com', port: 22, fingerprint: 'SHA256:x', line: 3 })).toBe(false);
    expect(isDropped({ key: 'keyRejected', keyName: 'id_ed25519', user: 'thomas' })).toBe(false);
  });
});
