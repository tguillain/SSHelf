import type { ITheme } from '@xterm/xterm';
import type { ResolvedTheme } from '../settings/types';

const DARK_THEME: ITheme = {
  background: '#0D1117',
  foreground: '#E6EDF3',
  cursor: '#4FD1A5',
  cursorAccent: '#0D1117',
  selectionBackground: '#264F78',
  black: '#484F58',
  red: '#FF7B72',
  green: '#7EE787',
  yellow: '#E3B341',
  blue: '#79C0FF',
  magenta: '#D2A8FF',
  cyan: '#56D4DD',
  white: '#E6EDF3',
  brightBlack: '#8B949E',
  brightRed: '#FFA198',
  brightGreen: '#A5F3B0',
  brightYellow: '#F2CC60',
  brightBlue: '#A5D6FF',
  brightMagenta: '#E2C5FF',
  brightCyan: '#B3F0FF',
  brightWhite: '#FFFFFF',
};

const LIGHT_THEME: ITheme = {
  background: '#FFFFFF',
  foreground: '#1F2328',
  cursor: '#0E7A57',
  cursorAccent: '#FFFFFF',
  selectionBackground: '#B6D7FF',
  black: '#24292F',
  red: '#CF222E',
  green: '#116329',
  yellow: '#7D4E00',
  blue: '#0550AE',
  magenta: '#8250DF',
  cyan: '#1B7C83',
  white: '#6E7781',
  brightBlack: '#57606A',
  brightRed: '#A40E26',
  brightGreen: '#1A7F37',
  brightYellow: '#633C01',
  brightBlue: '#0969DA',
  brightMagenta: '#A475F9',
  brightCyan: '#3192AA',
  brightWhite: '#8C959F',
};

export const TERMINAL_THEMES: Record<ResolvedTheme, ITheme> = {
  dark: DARK_THEME,
  light: LIGHT_THEME,
};

export const TERMINAL_FONT = '"JetBrains Mono", Consolas, "Courier New", monospace';
