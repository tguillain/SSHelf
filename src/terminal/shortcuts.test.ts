import { describe, expect, it } from 'vitest';
import { matchShortcut } from './shortcuts';

const event = (key: string, modifiers: Partial<KeyboardEvent> = {}) =>
  ({ key, code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...modifiers }) as KeyboardEvent;

const press = (key: string, modifiers: Partial<KeyboardEvent> = {}) => matchShortcut(event(key, modifiers));

describe('keyboard shortcuts', () => {
  it('works with Cmd on macOS and Ctrl elsewhere', () => {
    expect(press(',', { metaKey: true })).toBe('settings');
    expect(press(',', { ctrlKey: true })).toBe('settings');
    expect(press('=', { metaKey: true })).toBe('zoomIn');
    expect(press('-', { ctrlKey: true })).toBe('zoomOut');
  });

  it('needs Shift for copy, paste and search, so plain Ctrl+C still interrupts', () => {
    expect(press('c', { ctrlKey: true })).toBeNull();
    expect(press('C', { ctrlKey: true, shiftKey: true })).toBe('copy');
    expect(press('V', { ctrlKey: true, shiftKey: true })).toBe('paste');
    expect(press('F', { metaKey: true, shiftKey: true })).toBe('search');
  });

  it('ignores keys without a modifier, or with Alt', () => {
    expect(press(',')).toBeNull();
    expect(press(',', { metaKey: true, altKey: true })).toBeNull();
  });

  it('opens the palette with Cmd+K on a Mac, from anywhere', () => {
    expect(matchShortcut(event('k', { metaKey: true }), true)).toBe('palette');
    expect(matchShortcut(event('k', { ctrlKey: true }), true)).toBeNull();
  });

  it('leaves Ctrl+K to the shell on Windows and Linux, and uses Ctrl+Shift+K instead', () => {
    expect(matchShortcut(event('k', { ctrlKey: true }), false)).toBeNull();
    expect(matchShortcut(event('K', { ctrlKey: true, shiftKey: true }), false)).toBe('palette');
  });

  it('toggles broadcast with Cmd+Shift+B on a Mac and Ctrl+Shift+B elsewhere, leaving Ctrl+B to the shell on a Mac', () => {
    expect(matchShortcut(event('B', { metaKey: true, shiftKey: true }), true)).toBe('broadcast');
    expect(matchShortcut(event('B', { ctrlKey: true, shiftKey: true }), false)).toBe('broadcast');
    expect(matchShortcut(event('B', { ctrlKey: true, shiftKey: true }), true)).toBeNull();
    expect(matchShortcut(event('b', { ctrlKey: true }), false)).toBeNull();
  });

  it('saves output with Cmd+S on a Mac and Ctrl+Shift+S elsewhere, leaving Ctrl+S to the shell', () => {
    expect(matchShortcut(event('s', { metaKey: true }), true)).toBe('saveOutput');
    expect(matchShortcut(event('S', { ctrlKey: true, shiftKey: true }), false)).toBe('saveOutput');
    expect(matchShortcut(event('s', { ctrlKey: true }), false)).toBeNull();
    expect(matchShortcut(event('s', { ctrlKey: true }), true)).toBeNull();
  });
});
