export const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

export const modifierKey = isMac ? '⌘' : 'Ctrl';

export const searchShortcut = isMac ? '⌘K' : 'Ctrl K';
