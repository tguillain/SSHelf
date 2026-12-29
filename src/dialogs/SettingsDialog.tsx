import { useI18n } from '../i18n/useI18n';
import type { Locale } from '../i18n/types';
import type { ThemePreference } from '../settings/types';
import { useSettings } from '../settings/useSettings';
import { BackupSection } from '../backup/BackupSection';
import type { ImportPlan } from '../backup/backup';
import type { Connection } from '../connections/types';
import { SnippetsSection } from '../snippets/SnippetsSection';
import type { Snippet } from '../snippets/types';
import { Icon } from '../ui/Icon';
import { Overlay } from '../ui/Overlay';
import { shortcutLabel } from '../ui/platform';
import { Segmented } from '../ui/Segmented';

type SettingsDialogProps = {
  fontSize: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  snippets: Snippet[];
  startWithNewSnippet: boolean;
  onSaveSnippet: (snippet: Snippet) => void;
  onRemoveSnippet: (snippetId: string) => void;
  connections: Connection[];
  highlightBackup: boolean;
  onImport: (plan: ImportPlan) => void;
  onClose: () => void;
};

const THEME_ORDER: ThemePreference[] = ['system', 'light', 'dark'];

const LANGUAGES: { locale: Locale; name: string }[] = [
  { locale: 'en', name: 'English' },
  { locale: 'fr', name: 'Français' },
];

export const SettingsDialog = ({
  fontSize,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  snippets,
  startWithNewSnippet,
  onSaveSnippet,
  onRemoveSnippet,
  connections,
  highlightBackup,
  onImport,
  onClose,
}: SettingsDialogProps) => {
  const { locale, messages, setLocale } = useI18n();
  const { settings, updateSettings } = useSettings();
  const text = messages.settings;

  return (
    <Overlay name="settings" onDismiss={onClose} dismissOnBackdrop>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="dialog__header">
          <h2 id="settings-title" className="dialog__title">
            {text.title}
          </h2>
          <button
            type="button"
            className="icon-button"
            aria-label={text.close}
            autoFocus={!startWithNewSnippet}
            onClick={onClose}
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        <div className="dialog__body">
          <section className="settings__section" aria-labelledby="settings-appearance">
            <h3 id="settings-appearance" className="settings__heading">
              {text.appearance}
            </h3>
            <fieldset className="field">
              <legend className="field__label">{text.theme}</legend>
              <Segmented
                label={text.theme}
                value={settings.theme}
                options={THEME_ORDER.map((theme) => ({ value: theme, label: text.themes[theme] }))}
                onChange={(theme) => updateSettings({ theme })}
              />
              <p className="field__help">{text.themeHelp}</p>
            </fieldset>
            <fieldset className="field">
              <legend className="field__label">{text.language}</legend>
              <Segmented
                label={text.language}
                value={locale}
                options={LANGUAGES.map((language) => ({ value: language.locale, label: language.name, lang: language.locale }))}
                onChange={setLocale}
              />
            </fieldset>
          </section>

          <section className="settings__section" aria-labelledby="settings-terminal">
            <h3 id="settings-terminal" className="settings__heading">
              {text.terminal}
            </h3>
            <div className="field">
              <span className="field__label" id="settings-font-size">
                {text.fontSize}
              </span>
              <div className="settings__stepper" role="group" aria-labelledby="settings-font-size">
                <button
                  type="button"
                  className="button button--secondary button--icon"
                  aria-label={text.fontSizeDecrease}
                  onClick={onZoomOut}
                >
                  <Icon name="minimize" size={14} />
                </button>
                <output className="settings__value mono" aria-live="polite">
                  {text.fontSizeValue(fontSize)}
                </output>
                <button
                  type="button"
                  className="button button--secondary button--icon"
                  aria-label={text.fontSizeIncrease}
                  onClick={onZoomIn}
                >
                  <Icon name="plus" size={14} />
                </button>
                <button type="button" className="button button--secondary" onClick={onResetZoom}>
                  {text.fontSizeReset}
                </button>
              </div>
              <p className="field__help">{text.fontSizeHelp(shortcutLabel('+'), shortcutLabel('−'))}</p>
              <p className="field__help">{text.terminalInfo}</p>
            </div>
          </section>

          <section className="settings__section" aria-labelledby="settings-editing">
            <h3 id="settings-editing" className="settings__heading">
              {text.editing}
            </h3>
            <div className="field">
              <label htmlFor="settings-editor" className="field__label">
                {text.editorApp}
              </label>
              <input
                id="settings-editor"
                className="input"
                placeholder={text.editorPlaceholder}
                aria-describedby="settings-editor-help"
                value={settings.editorApp}
                onChange={(event) => updateSettings({ editorApp: event.target.value })}
              />
              <p id="settings-editor-help" className="field__help">
                {text.editorHelp}
              </p>
            </div>
          </section>

          <section className="settings__section" aria-labelledby="settings-clipboard">
            <h3 id="settings-clipboard" className="settings__heading">
              {text.clipboard}
            </h3>
            <label className="settings__toggle">
              <input
                type="checkbox"
                checked={settings.copyOnSelect}
                aria-describedby="settings-copy-help"
                onChange={(event) => updateSettings({ copyOnSelect: event.target.checked })}
              />
              <span>
                <span className="settings__toggle-label">{text.copyOnSelect}</span>
                <span id="settings-copy-help" className="field__help">
                  {text.copyOnSelectHelp}
                </span>
              </span>
            </label>
            <label className="settings__toggle">
              <input
                type="checkbox"
                checked={settings.rightClickPaste}
                aria-describedby="settings-paste-help"
                onChange={(event) => updateSettings({ rightClickPaste: event.target.checked })}
              />
              <span>
                <span className="settings__toggle-label">{text.rightClickPaste}</span>
                <span id="settings-paste-help" className="field__help">
                  {text.rightClickPasteHelp}
                </span>
              </span>
            </label>
          </section>

          <SnippetsSection
            snippets={snippets}
            startWithNew={startWithNewSnippet}
            onSave={onSaveSnippet}
            onRemove={onRemoveSnippet}
          />

          <BackupSection
            connections={connections}
            snippets={snippets}
            isHighlighted={highlightBackup}
            onImport={onImport}
          />
        </div>
      </div>
    </Overlay>
  );
};
