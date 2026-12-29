type Focusable = { focus: () => void; isConnected: boolean };

/** Closes a menu and runs its action: focus goes back first, so that whatever the action opens takes it. */
export const runMenuAction = (opener: Focusable | null, close: () => void, action: () => void) => {
  if (opener?.isConnected) {
    opener.focus();
  }
  close();
  action();
};

/** Gives focus back after something closed, unless the focus already went elsewhere. */
export const restoreFocus = (origin: Focusable | null, active: unknown, body: unknown) => {
  if ((active === null || active === body) && origin?.isConnected) {
    origin.focus();
  }
};

/** Where Tab must jump to stay inside a sheet, or null to let the browser move on. */
export const trappedIndex = (count: number, activeIndex: number, isBackwards: boolean): number | null => {
  if (count === 0) {
    return null;
  }
  if (activeIndex === -1) {
    return isBackwards ? count - 1 : 0;
  }
  if (isBackwards) {
    return activeIndex === 0 ? count - 1 : null;
  }
  return activeIndex === count - 1 ? 0 : null;
};

export const adjacentIndex = (count: number, index: number, step: 1 | -1) => (index + step + count) % count;
