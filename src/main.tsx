import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import '@xterm/xterm/css/xterm.css';
import './styles.css';
import { App } from './App';
import { LocaleProvider } from './i18n/LocaleProvider';
import { SettingsProvider } from './settings/SettingsProvider';

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <StrictMode>
      <LocaleProvider>
        <SettingsProvider>
          <App />
        </SettingsProvider>
      </LocaleProvider>
    </StrictMode>,
  );
}
