import { describe, expect, it } from 'vitest';
import type { Connection } from '../connections/types';
import { formatElapsed, outputFileName, outputHeader, scrollbackLines, type BufferLike } from './outputFile';

const buffer = (rows: [string, boolean][]): BufferLike => ({
  length: rows.length,
  getLine: (index) => {
    const row = rows[index];
    return row && { isWrapped: row[1], translateToString: () => row[0] };
  },
});

const web: Connection = {
  id: 'w',
  name: 'web-01',
  user: 'deploy',
  host: '10.0.1.21',
  port: 22,
  environment: 'prod',
  auth: 'key',
  keyName: 'id_ed25519',
};

describe('saved output', () => {
  it('joins wrapped lines and drops trailing blank lines', () => {
    const lines = scrollbackLines(
      buffer([
        ['$ echo a-very-long-', false],
        ['line', true],
        ['a-very-long-line   ', false],
        ['$', false],
        ['', false],
        ['   ', false],
      ]),
    );
    expect(lines).toEqual(['$ echo a-very-long-line', 'a-very-long-line', '$']);
  });

  it('says where and when the output came from', () => {
    expect(outputHeader('web-01 (2)', web, new Date(2026, 11, 2, 16, 5))).toBe(
      '# SSHelf · web-01 (2) (deploy@10.0.1.21) · 2026-12-02 16:05\n\n',
    );
  });

  it('suggests a file name without characters file systems refuse', () => {
    expect(outputFileName('web/01: prod', new Date(2026, 11, 2, 16, 45))).toBe('web-01- prod 2026-12-02 16-45.txt');
  });

  it('shows elapsed time as minutes and seconds, adding hours when needed', () => {
    expect(formatElapsed(134_000)).toBe('02:14');
    expect(formatElapsed(3_723_000)).toBe('1:02:03');
  });
});
