import { isMac } from '../ui/platform';

export type TerminalShortcut =
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  | 'settings'
  | 'palette'
  | 'search'
  | 'copy'
  | 'paste'
  | 'broadcast'
  | 'saveOutput';

export const matchShortcut = (event: KeyboardEvent, mac = isMac): TerminalShortcut | null => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) {
    return null;
  }
  const key = event.key.toLowerCase();
  if (key === 'k') {
    const isPalette = mac ? event.metaKey && !event.shiftKey : event.ctrlKey && event.shiftKey;
    return isPalette ? 'palette' : null;
  }
  if (key === '+' || key === '=') {
    return 'zoomIn';
  }
  if (key === '-' && !event.shiftKey) {
    return 'zoomOut';
  }
  if (event.code === 'Digit0' || event.code === 'Numpad0') {
    return 'zoomReset';
  }
  if (key === ',' && !event.shiftKey) {
    return 'settings';
  }
  if (key === 's' && mac && event.metaKey && !event.shiftKey) {
    return 'saveOutput';
  }
  if (!event.shiftKey) {
    return null;
  }
  if (key === 'f') {
    return 'search';
  }
  if (key === 'c') {
    return 'copy';
  }
  if (key === 'v') {
    return 'paste';
  }
  if (key === 'b' && (mac ? event.metaKey : event.ctrlKey)) {
    return 'broadcast';
  }
  if (key === 's' && !mac && event.ctrlKey) {
    return 'saveOutput';
  }
  return null;
};
