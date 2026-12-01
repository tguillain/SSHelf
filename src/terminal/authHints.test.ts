import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { authFailureHints } from './authHints';

const help = en.terminal.authHelp;

describe('hints after a refused login', () => {
  it('suggests the lowercase name when the username has capitals', () => {
    const hints = authFailureHints({ key: 'keyRejected', keyName: 'id_ed25519', user: 'Thomas' }, help);
    expect(hints).toHaveLength(3);
    expect(hints[0]).toContain('"thomas"');
    expect(hints[1]).toContain('~/.ssh/id_ed25519.pub');
  });

  it('asks a neutral question when the username is already lowercase', () => {
    const [userHint] = authFailureHints({ key: 'keyRejected', keyName: 'id_ed25519', user: 'thomas' }, help);
    expect(userHint).toBe(help.username('thomas'));
  });

  it('gives agent-specific hints for an agent login', () => {
    const hints = authFailureHints({ key: 'agentKeysRejected', user: 'deploy' }, help);
    expect(hints).toContain(help.agentEmpty);
    expect(hints.join(' ')).not.toContain('.pub');
  });

  it('adds nothing for other errors', () => {
    expect(authFailureHints({ key: 'passwordRejected' }, help)).toEqual([]);
    expect(authFailureHints({ key: 'tcpTimeout', host: 'example.com', port: 22 }, help)).toEqual([]);
  });
});
