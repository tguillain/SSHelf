import { setTheme } from '@tauri-apps/api/app';
import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { isMac } from '../ui/platform';
import { announce, useShared } from '../sharedState';
import { SettingsContext } from './SettingsContext';
import type { ResolvedTheme, Settings, ThemePreference } from './types';

const STORAGE_KEY = 'sshelf.settings';
const DARK_QUERY = '(prefers-color-scheme: dark)';

const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  copyOnSelect: true,
  rightClickPaste: true,
  editorApp: '',
  isSidebarHidden: false,
};

const isThemePreference = (value: unknown): value is ThemePreference =>
  value === 'system' || value === 'light' || value === 'dark';

const readStoredSettings = (): Settings => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    if (typeof stored !== 'object' || stored === null) {
      return DEFAULT_SETTINGS;
    }
    const { theme, copyOnSelect, rightClickPaste, editorApp, isSidebarHidden } = stored as Record<string, unknown>;
    return {
      theme: isThemePreference(theme) ? theme : DEFAULT_SETTINGS.theme,
      copyOnSelect: typeof copyOnSelect === 'boolean' ? copyOnSelect : DEFAULT_SETTINGS.copyOnSelect,
      rightClickPaste: typeof rightClickPaste === 'boolean' ? rightClickPaste : DEFAULT_SETTINGS.rightClickPaste,
      editorApp: typeof editorApp === 'string' ? editorApp : DEFAULT_SETTINGS.editorApp,
      isSidebarHidden: typeof isSidebarHidden === 'boolean' ? isSidebarHidden : DEFAULT_SETTINGS.isSidebarHidden,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
};

const storeSettings = (settings: Settings) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    return;
  }
};

const systemTheme = (): ResolvedTheme => (window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light');

const useSystemTheme = () => {
  const [theme, setTheme] = useState<ResolvedTheme>(systemTheme);

  useEffect(() => {
    const query = window.matchMedia(DARK_QUERY);
    const handleChange = () => setTheme(query.matches ? 'dark' : 'light');
    query.addEventListener('change', handleChange);
    return () => query.removeEventListener('change', handleChange);
  }, []);

  return theme;
};

type SettingsProviderProps = {
  children: ReactNode;
};

export const SettingsProvider = ({ children }: SettingsProviderProps) => {
  const [settings, setSettings] = useState<Settings>(readStoredSettings);
  const systemResolved = useSystemTheme();
  useShared<Settings>(STORAGE_KEY, setSettings);
  const resolvedTheme = settings.theme === 'system' ? systemResolved : settings.theme;

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);

  // The window's own material and the menus follow the same theme as the page.
  const { theme } = settings;
  useEffect(() => {
    if (isMac) {
      setTheme(theme === 'system' ? null : theme).catch((error: unknown) => console.warn('Could not set the theme', error));
    }
  }, [theme]);

  const value = useMemo(
    () => ({
      settings,
      resolvedTheme,
      updateSettings: (changes: Partial<Settings>) =>
        setSettings((current) => {
          const next = { ...current, ...changes };
          storeSettings(next);
          announce(STORAGE_KEY, next);
          return next;
        }),
    }),
    [settings, resolvedTheme],
  );

  return <SettingsContext value={value}>{children}</SettingsContext>;
};
