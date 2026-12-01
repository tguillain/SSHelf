import { describe, expect, it } from 'vitest';
import { parseSnippets, withSnippet } from './storage';

describe('snippet storage', () => {
  it('keeps only well-formed snippets and survives bad data', () => {
    expect(parseSnippets(null)).toEqual([]);
    expect(parseSnippets('not json')).toEqual([]);
    expect(parseSnippets('{"id":"1"}')).toEqual([]);
    expect(parseSnippets('[{"id":"1","name":"a","command":"ls"},{"id":2},null]')).toEqual([
      { id: '1', name: 'a', command: 'ls' },
    ]);
  });

  it('adds or replaces by id, trimming the name and trailing blank lines', () => {
    const first = withSnippet([], { id: '1', name: ' Logs ', command: 'tail -f log\n\n' });
    expect(first).toEqual([{ id: '1', name: 'Logs', command: 'tail -f log' }]);
    const multiLine = withSnippet(first, { id: '2', name: 'Two', command: '  cd /srv\n  ls\n' });
    expect(multiLine[1].command).toBe('  cd /srv\n  ls');
    expect(withSnippet(multiLine, { id: '1', name: 'Errors', command: 'tail -f err' })).toEqual([
      { id: '1', name: 'Errors', command: 'tail -f err' },
      multiLine[1],
    ]);
  });
});
