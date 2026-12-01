export const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

export const modifierKey = isMac ? '⌘' : 'Ctrl';

export const searchShortcut = isMac ? '⌘K' : 'Ctrl K';

export const shortcutLabel = (key: string) => (isMac ? `${modifierKey}${key}` : `${modifierKey}+${key}`);

export const isWindows = /Windows/.test(navigator.userAgent);

export const dropPositionScale = () => (isWindows ? window.devicePixelRatio || 1 : 1);
