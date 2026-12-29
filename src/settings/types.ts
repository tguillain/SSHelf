export type ThemePreference = 'system' | 'light' | 'dark';

export type ResolvedTheme = 'light' | 'dark';

export type Settings = {
  theme: ThemePreference;
  copyOnSelect: boolean;
  rightClickPaste: boolean;
  editorApp: string;
  isSidebarHidden: boolean;
};

export type SettingsContextValue = {
  settings: Settings;
  resolvedTheme: ResolvedTheme;
  updateSettings: (changes: Partial<Settings>) => void;
};
