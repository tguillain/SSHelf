import { describe, expect, it } from 'vitest';
import { createTyping, isDeliberate, mayFocusButton, mayFocusField, type Press } from './answerGate';
import { GUARD_MS } from './layers';

const button = {};
const click = (press: Press | null, isAcceptedNow: boolean, isPointer = true) =>
  isDeliberate(press, { isPointer, button, isActivatedFrom: (target) => target === button }, isAcceptedNow);

const press = (kind: Press['kind'], isAccepted: boolean, target: unknown = button): Press => ({ kind, target, isAccepted });

describe('a press answers only if it started after the delay', () => {
  it('refuses a press started during the delay, even released after it', () => {
    expect(click(press('pointer', false), true)).toBe(false);
    expect(click(press('key', false), true, false)).toBe(false);
  });

  it('accepts a press made after the delay, on the button itself', () => {
    expect(click(press('pointer', true), true)).toBe(true);
    expect(click(press('key', true), true, false)).toBe(true);
    expect(click(press('pointer', true, {}), true)).toBe(false);
    expect(click(press('key', true, {}), true, false)).toBe(false);
  });

  it('refuses a mouse click whose press was not seen', () => {
    expect(click(null, true)).toBe(false);
    expect(click(press('key', true), true)).toBe(false);
  });

  it('lets assistive technologies click once the delay is over, whatever was pressed before', () => {
    expect(click(null, true, false)).toBe(true);
    expect(click(null, false, false)).toBe(false);
    expect(click(press('pointer', false), true, false)).toBe(true);
  });
});

describe('createTyping', () => {
  it('remembers the last key, but not a modifier or Caps Lock', () => {
    const clock = { time: 100 };
    const typing = createTyping(() => clock.time);
    typing.keyDown('a');
    clock.time = 900;
    ['Shift', 'Meta', 'CapsLock'].forEach(typing.keyDown);
    expect(typing.lastKeyAt()).toBe(100);
  });
});

describe('mayFocusButton', () => {
  const rest = { wasBusy: false, isInOtherField: false, lastKeyAt: Number.NEGATIVE_INFINITY, displayedAt: 5000 };

  it('gives the usual button the focus at rest', () => {
    expect(mayFocusButton(rest)).toBe(true);
    expect(mayFocusButton({ ...rest, lastKeyAt: 5000 - GUARD_MS })).toBe(true);
  });

  it.each([
    ['typing in the Files panel or a terminal', { isInOtherField: true }],
    ['a key just before the request', { lastKeyAt: 4800 }],
    ['a key during its delay', { lastKeyAt: 5300 }],
    ['a sheet in the way', { wasBusy: true }],
  ])('never after %s', (_label, change) => {
    expect(mayFocusButton({ ...rest, ...change })).toBe(false);
  });
});

describe('mayFocusField', () => {
  it('gives a password field the focus even right after a key, but never from another field or a sheet', () => {
    expect(mayFocusField({ wasBusy: false, isInOtherField: false })).toBe(true);
    expect(mayFocusField({ wasBusy: false, isInOtherField: true })).toBe(false);
    expect(mayFocusField({ wasBusy: true, isInOtherField: false })).toBe(false);
  });
});
