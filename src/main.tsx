import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import '@xterm/xterm/css/xterm.css';
import './styles.css';
import { loadTerminalFont } from './terminal/font';
import { installLayerListeners } from './ui/layerDom';

const start = async () => {
  // Dropped from production builds, where import.meta.env.DEV is false. A real Tauri window cannot be mocked.
  const demo =
    import.meta.env.DEV && !('__TAURI_INTERNALS__' in window) && new URLSearchParams(window.location.search).has('demo')
      ? (await import('./demo/install')).installDemo()
      : null;

  // Imported after the demo is installed: the platform is read when these modules load.
  const isSettings = new URLSearchParams(window.location.search).has('settings');
  const [Page, { LocaleProvider }, { SettingsProvider }, { isMac }] = await Promise.all([
    isSettings ? import('./settings/SettingsWindow').then((page) => page.SettingsWindow) : import('./App').then((page) => page.App),
    import('./i18n/LocaleProvider'),
    import('./settings/SettingsProvider'),
    import('./ui/platform'),
  ]);
  document.documentElement.dataset.platform = isMac ? 'mac' : 'windows';

  installLayerListeners();

  // A terminal measures its cells when it opens: the font has to be there first.
  await loadTerminalFont(document.fonts);

  const root = document.getElementById('root');
  if (root) {
    createRoot(root).render(
      <StrictMode>
        <LocaleProvider>
          <SettingsProvider>
            <Page />
          </SettingsProvider>
        </LocaleProvider>
      </StrictMode>,
    );
  }
  await demo?.();
};

void start();
