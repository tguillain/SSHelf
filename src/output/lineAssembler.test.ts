import { describe, expect, it } from 'vitest';
import { LineAssembler } from './lineAssembler';

const lines = (...chunks: string[]) => {
  const assembler = new LineAssembler();
  const done = chunks.flatMap((chunk) => assembler.feed(chunk));
  const rest = assembler.flush();
  return rest === null ? done : [...done, rest];
};

describe('line assembler', () => {
  it('drops colours and keeps the text', () => {
    expect(lines('\x1b[1;32mdeploy@web-01\x1b[0m:\x1b[34m~\x1b[0m$ ls\r\n')).toEqual(['deploy@web-01:~$ ls']);
  });

  it('keeps only the last state of a line redrawn with carriage returns', () => {
    expect(lines('Progress: 10%\rProgress: 55%\rProgress: 100%\r\n')).toEqual(['Progress: 100%']);
  });

  it('clears what erase-line removes, so shorter redraws leave no leftovers', () => {
    expect(lines('Downloading packages...\r\x1b[KDone\r\n')).toEqual(['Done']);
    expect(lines('old text here\r\x1b[2Knew\r\n')).toEqual(['new']);
  });

  it('handles backspace, as when a shell erases a typed character', () => {
    expect(lines('lss\b \b -la\r\n')).toEqual(['ls -la']);
  });

  it('works across chunk boundaries, even inside an escape sequence', () => {
    expect(lines('\x1b[3', '1mred\x1b', '[0m line\r', '\n')).toEqual(['red line']);
  });

  it('skips window titles and other string sequences', () => {
    expect(lines('\x1b]0;deploy@web-01: ~\x07$ \x1b]2;title\x1b\\pwd\r\n')).toEqual(['$ pwd']);
  });

  it('keeps empty lines and trims trailing spaces', () => {
    expect(lines('a   \r\n\r\nb\r\n')).toEqual(['a', '', 'b']);
  });

  it('returns an unfinished line on flush, such as a prompt', () => {
    const assembler = new LineAssembler();
    expect(assembler.feed('total 4\r\ndeploy@web-01:~$ ')).toEqual(['total 4']);
    expect(assembler.flush()).toBe('deploy@web-01:~$');
    expect(assembler.flush()).toBeNull();
  });

  it('moves to a column, as some progress bars do', () => {
    expect(lines('50%\x1b[1G99%\r\n')).toEqual(['99%']);
  });
});
