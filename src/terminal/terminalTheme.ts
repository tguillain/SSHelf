import type { ITheme } from '@xterm/xterm';
import type { Environment } from '../connections/types';
import type { ResolvedTheme } from '../settings/types';

// The pane draws the background, under the toolbar and the tabs too. The terminal is transparent
// over it, but still needs its colour to keep the text readable: these two values must match
// --terminal in styles.css.
const BACKGROUNDS: Record<ResolvedTheme, { normal: string; production: string }> = {
  dark: { normal: '#1C1C1E', production: '#331719' },
  light: { normal: '#FFFFFF', production: '#FAE6E3' },
};

const DARK_PALETTE: ITheme = {
  foreground: '#E9E9EC',
  cursor: '#4FD1A5',
  cursorAccent: '#0B2A20',
  selectionBackground: '#264F78',
  black: '#6E6E76',
  red: '#FF7B72',
  green: '#7EE787',
  yellow: '#E3B341',
  blue: '#79C0FF',
  magenta: '#D2A8FF',
  cyan: '#56D4DD',
  white: '#E9E9EC',
  brightBlack: '#A2A2A9',
  brightRed: '#FFA198',
  brightGreen: '#A5F3B0',
  brightYellow: '#F2CC60',
  brightBlue: '#A5D6FF',
  brightMagenta: '#E2C5FF',
  brightCyan: '#B3F0FF',
  brightWhite: '#FFFFFF',
  scrollbarSliderBackground: 'rgba(255,255,255,0.16)',
  scrollbarSliderHoverBackground: 'rgba(255,255,255,0.28)',
  scrollbarSliderActiveBackground: 'rgba(255,255,255,0.36)',
};

const LIGHT_PALETTE: ITheme = {
  foreground: '#1F2023',
  cursor: '#0E7A57',
  cursorAccent: '#FFFFFF',
  selectionBackground: '#B6D7FF',
  black: '#1F2023',
  red: '#A8201A',
  green: '#0B5A22',
  yellow: '#6B4300',
  blue: '#0A4A9E',
  magenta: '#6B3FC4',
  cyan: '#0C5A61',
  white: '#5E5E64',
  brightBlack: '#55555B',
  brightRed: '#8E1B16',
  brightGreen: '#136B2C',
  brightYellow: '#573600',
  brightBlue: '#0B57B8',
  brightMagenta: '#7C4DD6',
  brightCyan: '#0E6971',
  brightWhite: '#6E6E73',
  scrollbarSliderBackground: 'rgba(0,0,0,0.18)',
  scrollbarSliderHoverBackground: 'rgba(0,0,0,0.3)',
  scrollbarSliderActiveBackground: 'rgba(0,0,0,0.4)',
};

const PALETTES: Record<ResolvedTheme, ITheme> = { dark: DARK_PALETTE, light: LIGHT_PALETTE };

export const terminalTheme = (theme: ResolvedTheme, environment: Environment): ITheme => ({
  ...PALETTES[theme],
  background: `${BACKGROUNDS[theme][environment === 'prod' ? 'production' : 'normal']}00`,
});

export const TERMINAL_FONT = '"JetBrains Mono", "SF Mono", Menlo, Consolas, monospace';
