import { describe, expect, it } from 'vitest';
import { matchShortcut } from './shortcuts';

const press = (key: string, modifiers: Partial<KeyboardEvent> = {}) =>
  matchShortcut({ key, code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...modifiers } as KeyboardEvent);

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
});
