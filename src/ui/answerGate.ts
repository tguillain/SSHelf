import { GUARD_MS } from './layers';

const MODIFIERS = ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'AltGraph'];

/** When the last key was typed: someone writing must not be given a button to press. */
export const createTyping = (now: () => number) => {
  let lastKeyAt = Number.NEGATIVE_INFINITY;

  return {
    lastKeyAt: () => lastKeyAt,
    keyDown: (key: string) => {
      if (!MODIFIERS.includes(key)) {
        lastKeyAt = now();
      }
    },
  };
};

export type Press = { kind: 'pointer' | 'key'; target: unknown; isAccepted: boolean };

type Click = {
  isPointer: boolean;
  button: unknown;
  /** Whether a key pressed on `target` activates the button: itself, or a field of its form. */
  isActivatedFrom: (target: unknown) => boolean;
};

/**
 * A click answers only if the press behind it started after the delay, on that very button. What is
 * still held down does not matter: no release is waited for, since some never reach the page.
 */
export const isDeliberate = (press: Press | null, click: Click, isAcceptedNow: boolean) => {
  if (click.isPointer) {
    return press?.kind === 'pointer' && press.isAccepted && press.target === click.button;
  }
  if (press?.kind === 'key') {
    return press.isAccepted && click.isActivatedFrom(press.target);
  }
  // Assistive technologies click without pressing anything.
  return isAcceptedNow;
};

type FocusState = {
  /** A sheet or a menu was open over, or under, the request. */
  wasBusy: boolean;
  isInOtherField: boolean;
  lastKeyAt: number;
  displayedAt: number;
};

/** Whether a field of the request may take the focus at once: what is typed next is meant for it. */
export const mayFocusField = ({ wasBusy, isInOtherField }: Pick<FocusState, 'wasBusy' | 'isInOtherField'>) =>
  !wasBusy && !isInOtherField;

/** Whether a button of the request may take it once the delay is over: never from someone writing. */
export const mayFocusButton = ({ lastKeyAt, displayedAt, ...state }: FocusState) =>
  mayFocusField(state) && lastKeyAt <= displayedAt - GUARD_MS;
