import { describe, expect, it } from 'vitest';
import { isTerminalReply } from './terminalReplies';

describe('terminal replies', () => {
  it('recognises answers the terminal sends by itself', () => {
    for (const reply of [
      '\x1b[?1;2c',
      '\x1b[>0;276;0c',
      '\x1b[12;40R',
      '\x1b[0n',
      '\x1b[I',
      '\x1b[O',
      '\x1b[?2004;1$y',
      '\x1b]11;rgb:0d0d/1111/1717\x07',
      '\x1b]10;rgb:ffff/ffff/ffff\x1b\\',
      '\x1bP1$r0m\x1b\\',
    ]) {
      expect(isTerminalReply(reply), JSON.stringify(reply)).toBe(true);
    }
  });

  it('lets typed keys, arrows, pastes and Ctrl+C through', () => {
    for (const typed of ['l', 'ls -la\r', '\x03', '\t', '\x1b[A', '\x1b[1;5D', '\x1b', '\x1b[200~echo hi\x1b[201~', 'c']) {
      expect(isTerminalReply(typed), JSON.stringify(typed)).toBe(false);
    }
  });
});
