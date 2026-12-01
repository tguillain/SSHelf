import { describe, expect, it } from 'vitest';
import { fuzzyMatch } from './fuzzy';

const score = (query: string, text: string) => fuzzyMatch(query, text)?.score ?? null;

describe('forgiving matching', () => {
  it('matches letters in order, not necessarily side by side', () => {
    expect(fuzzyMatch('vhst', 'VPS Hostinger')).not.toBeNull();
    expect(fuzzyMatch('vps', 'VPS Hostinger')?.indices).toEqual([0, 1, 2]);
  });

  it('ignores case and spaces in the query', () => {
    expect(fuzzyMatch('VPS host', 'vps hostinger')).not.toBeNull();
  });

  it('refuses letters out of order or missing', () => {
    expect(fuzzyMatch('spv', 'VPS Hostinger')).toBeNull();
    expect(fuzzyMatch('vpsx', 'VPS Hostinger')).toBeNull();
  });

  it('matches everything with an empty query', () => {
    expect(fuzzyMatch('  ', 'anything')).toEqual({ score: 0, indices: [] });
  });

  it('ranks word starts and runs of letters above scattered letters', () => {
    expect(score('host', 'VPS Hostinger')).toBeGreaterThan(score('host', 'a ghost in the shell') ?? -Infinity);
    expect(score('web', 'web-prod-02')).toBeGreaterThan(score('web', 'new big server') ?? -Infinity);
  });

  it('prefers a match at a word start, even later in the text', () => {
    expect(fuzzyMatch('p', 'VPS prod')?.indices).toEqual([4]);
  });

  it('ranks a prefix above the same letters further in', () => {
    expect(score('set', 'Settings')).toBeGreaterThan(score('set', 'Reset theme') ?? -Infinity);
  });
});
