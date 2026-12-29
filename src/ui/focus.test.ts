import { describe, expect, it } from 'vitest';
import { adjacentIndex, restoreFocus, runMenuAction, trappedIndex } from './focus';

const fakePage = () => {
  const page = {
    active: 'body' as string,
    element: (name: string, isConnected = true) => ({ isConnected, focus: () => void (page.active = name) }),
  };
  return page;
};

describe('runMenuAction', () => {
  it('leaves the focus to the sheet that the chosen action opens', () => {
    const page = fakePage();
    runMenuAction(page.element('row'), () => undefined, page.element('sheet field').focus);
    expect(page.active).toBe('sheet field');
  });

  it('gives the focus back to the opener when the action opens nothing', () => {
    const page = fakePage();
    runMenuAction(page.element('row'), () => undefined, () => undefined);
    expect(page.active).toBe('row');
  });
});

describe('restoreFocus', () => {
  it('returns to the origin when the focus was lost', () => {
    const page = fakePage();
    restoreFocus(page.element('terminal'), 'body', 'body');
    expect(page.active).toBe('terminal');
  });

  it('never steals the focus from something else, nor focuses a removed element', () => {
    const page = fakePage();
    restoreFocus(page.element('terminal'), 'other sheet', 'body');
    restoreFocus(page.element('deleted row', false), 'body', 'body');
    expect(page.active).toBe('body');
  });
});

describe('trappedIndex', () => {
  it('wraps Tab at both ends and lets the browser move in between', () => {
    expect(trappedIndex(3, 2, false)).toBe(0);
    expect(trappedIndex(3, 0, true)).toBe(2);
    expect(trappedIndex(3, 1, false)).toBeNull();
    expect(trappedIndex(3, -1, false)).toBe(0);
  });
});

describe('adjacentIndex', () => {
  it('goes round the list', () => {
    expect(adjacentIndex(3, 2, 1)).toBe(0);
    expect(adjacentIndex(3, 0, -1)).toBe(2);
  });
});
