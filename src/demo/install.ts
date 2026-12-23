import { en } from '../i18n/en';
import { fr } from '../i18n/fr';
import { installDemoBackend } from './backend';
import { SCENARIOS } from './scenarios';

// Development only, loaded from main.tsx when the address has "?demo=…":
// the interface runs in a plain browser on made-up data, with no SSH and no file access.
const WINDOWS_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) SSHelf-demo';
const MAC_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) SSHelf-demo';

const THEMES: Record<string, 'light' | 'dark'> = { serveurs: 'light', connexion: 'light', windows: 'light' };

export const installDemo = () => {
  const params = new URLSearchParams(window.location.search);
  const scenario = params.get('demo') || 'main';
  const platform = params.get('platform') ?? (scenario === 'windows' ? 'windows' : 'mac');
  const locale = params.get('lang') === 'en' ? 'en' : 'fr';
  const userAgent = platform === 'windows' ? WINDOWS_AGENT : MAC_AGENT;

  Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => userAgent });
  window.localStorage.clear();
  window.localStorage.setItem('sshelf.locale', locale);
  window.localStorage.setItem('sshelf.settings', JSON.stringify({ theme: params.get('theme') ?? THEMES[scenario] ?? 'dark' }));
  installDemoBackend(scenario);

  return async () => {
    // The real window buttons are drawn by macOS, which a browser cannot do.
    if (platform === 'mac') {
      const lights = document.createElement('div');
      lights.style.cssText = 'position:fixed;left:20px;top:19px;z-index:30;display:flex;gap:9px';
      lights.setAttribute('aria-hidden', 'true');
      for (const color of ['#ff5f57', '#febc2e', '#28c840']) {
        const light = document.createElement('span');
        light.style.cssText = `width:14px;height:14px;border-radius:7px;background:${color}`;
        lights.append(light);
      }
      document.body.append(lights);
    }
    await document.fonts.ready;
    try {
      await SCENARIOS[scenario]?.(locale === 'en' ? en : fr);
      document.body.dataset.demoReady = 'true';
    } catch (error) {
      console.error(error);
      document.body.dataset.demoReady = String(error);
    }
  };
};
