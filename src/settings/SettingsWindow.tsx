import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { loadConnections } from '../backend';
import { BackupSection } from '../backup/BackupSection';
import type { Connection } from '../connections/types';
import type { Locale } from '../i18n/types';
import { useI18n } from '../i18n/useI18n';
import { announce, settingsTab } from '../sharedState';
import { SnippetsSection } from '../snippets/SnippetsSection';
import { useSnippets } from '../snippets/useSnippets';
import { useFontSize } from '../terminal/useFontSize';
import { Icon, type IconName } from '../ui/Icon';
import { shortcutLabel } from '../ui/platform';
import type { ThemePreference } from './types';
import { useSettings } from './useSettings';

type Tab = 'general' | 'terminal' | 'snippets' | 'backup';

const TABS: { id: Tab; icon: IconName }[] = [
  { id: 'general', icon: 'settings' },
  { id: 'terminal', icon: 'terminal' },
  { id: 'snippets', icon: 'snippet' },
  { id: 'backup', icon: 'download' },
];

const THEMES: ThemePreference[] = ['system', 'light', 'dark'];

const LANGUAGES: { locale: Locale; name: string }[] = [
  { locale: 'fr', name: 'Français' },
  { locale: 'en', name: 'English' },
];

const TAB_KEY = 'sshelf.settingsTab';

const isTab = (value: string | null): value is Tab => TABS.some((tab) => tab.id === value);

/** Settings reopen on the tab they were left on, as in Safari. */
const tabFor = (target: string | null): Tab => {
  if (target === 'newSnippet') {
    return 'snippets';
  }
  const stored = localStorage.getItem(TAB_KEY);
  return isTab(target) ? target : isTab(stored) ? stored : 'general';
};

type RowProps = { label: string; htmlFor?: string; help?: ReactNode; children: ReactNode };

const Row = ({ label, htmlFor, help, children }: RowProps) => (
  <div className="prefs__row">
    <label className="prefs__label" htmlFor={htmlFor}>
      {label}
    </label>
    <div className="prefs__control">
      {children}
      {help && <p className="prefs__help">{help}</p>}
    </div>
  </div>
);

export const SettingsWindow = () => {
  const { locale, messages, setLocale } = useI18n();
  const { settings, updateSettings } = useSettings();
  const { fontSize, zoomIn, zoomOut, resetZoom } = useFontSize();
  const snippets = useSnippets();
  const [tab, setTab] = useState<Tab>(() => tabFor(settingsTab));
  const [newSnippetCount, setNewSnippetCount] = useState(settingsTab === 'newSnippet' ? 1 : 0);
  const [connections, setConnections] = useState<Connection[]>([]);
  const pageRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const text = messages.settings;
  const colon = (label: string) => (locale === 'fr' ? `${label} :` : `${label}:`);

  const choose = (next: Tab) => {
    localStorage.setItem(TAB_KEY, next);
    setTab(next);
  };

  useEffect(() => {
    const unlisten = listen<string>('settings-tab', ({ payload }) => {
      if (payload) {
        choose(tabFor(payload));
      }
      if (payload === 'newSnippet') {
        setNewSnippetCount((count) => count + 1);
      }
    });
    return () => {
      void unlisten.then((stop) => stop()).catch(() => undefined);
    };
  }, []);

  // The main window owns the servers: they are read again each time this one comes to the front.
  useEffect(() => {
    const read = () => {
      loadConnections()
        .then(setConnections)
        .catch((error: unknown) => console.warn('Could not read the servers', error));
    };
    read();
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        void getCurrentWindow().close();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    getCurrentWindow().setTitle(text.title).catch(() => undefined);
  }, [text.title]);

  // The window is as tall as its tab.
  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!page) {
      return;
    }
    const observer = new ResizeObserver(() => {
      const current = getCurrentWindow();
      current
        .setSize(new LogicalSize(page.offsetWidth, page.offsetHeight))
        .then(() => current.show())
        .catch((error: unknown) => console.warn('Could not size the settings', error));
    });
    observer.observe(page);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="prefs" ref={pageRef}>
      <header className="prefs__header" data-tauri-drag-region>
        <h1 className="prefs__title" data-tauri-drag-region>
          {text.tabs[tab]}
        </h1>
        <div className="prefs__tabs" role="tablist" data-tauri-drag-region>
          {TABS.map(({ id: value, icon }) => (
            <button
              key={value}
              type="button"
              role="tab"
              id={`${id}-${value}`}
              aria-selected={tab === value}
              aria-controls={`${id}-panel`}
              className="prefs__tab"
              onClick={() => choose(value)}
            >
              <Icon name={icon} size={24} strokeWidth={1.5} />
              {text.tabs[value]}
            </button>
          ))}
        </div>
      </header>
      <div className="prefs__panel" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`}>
        {tab === 'general' && (
          <>
            <Row label={colon(text.theme)} htmlFor={`${id}-theme`}>
              <select id={`${id}-theme`} value={settings.theme} onChange={(event) => updateSettings({ theme: event.target.value as ThemePreference })}>
                {THEMES.map((theme) => (
                  <option key={theme} value={theme}>
                    {text.themes[theme]}
                  </option>
                ))}
              </select>
            </Row>
            <Row label={colon(text.language)} htmlFor={`${id}-language`}>
              <select id={`${id}-language`} value={locale} onChange={(event) => setLocale(event.target.value as Locale)}>
                {LANGUAGES.map((language) => (
                  <option key={language.locale} value={language.locale} lang={language.locale}>
                    {language.name}
                  </option>
                ))}
              </select>
            </Row>
            <Row label={colon(text.editorApp)} htmlFor={`${id}-editor`} help={text.editorHelp}>
              <input
                id={`${id}-editor`}
                type="text"
                className="prefs__text"
                placeholder={text.editorPlaceholder}
                value={settings.editorApp}
                onChange={(event) => updateSettings({ editorApp: event.target.value })}
              />
            </Row>
          </>
        )}
        {tab === 'terminal' && (
          <>
            <Row label={colon(text.fontSize)} help={text.fontSizeHelp(shortcutLabel('+'), shortcutLabel('−'))}>
              <div className="prefs__inline" role="group" aria-label={text.fontSize}>
                <button type="button" className="prefs__button" aria-label={text.fontSizeDecrease} onClick={zoomOut}>
                  −
                </button>
                <output className="prefs__value" aria-live="polite">
                  {text.fontSizeValue(fontSize)}
                </output>
                <button type="button" className="prefs__button" aria-label={text.fontSizeIncrease} onClick={zoomIn}>
                  +
                </button>
                <button type="button" className="prefs__button" onClick={resetZoom}>
                  {text.fontSizeReset}
                </button>
              </div>
            </Row>
            <Row label={text.copyLabel}>
              <label className="prefs__check" title={text.copyOnSelectHelp}>
                <input type="checkbox" checked={settings.copyOnSelect} onChange={(event) => updateSettings({ copyOnSelect: event.target.checked })} />
                {text.copyOnSelect}
              </label>
              <label className="prefs__check">
                <input type="checkbox" checked={settings.rightClickPaste} onChange={(event) => updateSettings({ rightClickPaste: event.target.checked })} />
                {text.rightClickPaste}
              </label>
              <p className="prefs__help prefs__help--check">{text.rightClickPasteHelp}</p>
            </Row>
          </>
        )}
        {tab === 'snippets' && (
          <SnippetsSection
            key={newSnippetCount}
            snippets={snippets.snippets}
            startWithNew={newSnippetCount > 0}
            onSave={snippets.save}
            onRemove={snippets.remove}
          />
        )}
        {tab === 'backup' && (
          <BackupSection
            connections={connections}
            snippets={snippets.snippets}
            isHighlighted={false}
            onImport={(plan) => {
              announce('import', plan);
              setConnections((current) => [...current, ...plan.connections]);
            }}
          />
        )}
      </div>
    </div>
  );
};
