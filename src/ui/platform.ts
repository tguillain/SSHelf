export const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

export const modifierKey = isMac ? '⌘' : 'Ctrl';

export const paletteShortcut = isMac ? '⌘K' : 'Ctrl+Shift+K';

export const shortcutLabel = (key: string) => (isMac ? `${modifierKey}${key}` : `${modifierKey}+${key}`);

export const isWindows = /Windows/.test(navigator.userAgent);

export const dropPositionScale = () => (isWindows ? window.devicePixelRatio || 1 : 1);
