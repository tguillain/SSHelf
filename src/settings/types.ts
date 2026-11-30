export type ThemePreference = 'system' | 'light' | 'dark';

export type ResolvedTheme = 'light' | 'dark';

export type Settings = {
  theme: ThemePreference;
  copyOnSelect: boolean;
  rightClickPaste: boolean;
};

export type SettingsContextValue = {
  settings: Settings;
  resolvedTheme: ResolvedTheme;
  updateSettings: (changes: Partial<Settings>) => void;
};
