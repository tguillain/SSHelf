import type { Messages } from '../i18n/types';

// Drives the real interface with DOM events until it shows what the mockup shows.
const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

const find = async <Element extends HTMLElement>(selector: string, text?: string): Promise<Element> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const match = Array.from(document.querySelectorAll<Element>(selector)).find(
      (element) => text === undefined || element.textContent?.trim() === text || element.getAttribute('aria-label') === text,
    );
    if (match) {
      return match;
    }
    await pause(25);
  }
  throw new Error(`Demo: no element ${selector} ${text ?? ''}`);
};

const click = async (selector: string, text?: string) => {
  (await find(selector, text)).click();
  await pause(60);
};

const row = async (name: string) => {
  const element = await find<HTMLSpanElement>('.server__name', name);
  return element.parentElement as HTMLButtonElement;
};

const connect = async (name: string) => {
  (await row(name)).click();
  await pause(120);
};

const openMenu = async (name: string) => {
  const element = await row(name);
  const rect = element.getBoundingClientRect();
  element.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left + 132, clientY: rect.top + 16 }),
  );
  await pause(60);
};

const startTunnels = async (messages: Messages) => {
  await openMenu('web-prod-01');
  await click('.menu__item', messages.connectionRow.startTunnels);
};

const tab = (name: string) => click('.tab__name', name);

// Selects a server without leaving a session open, to show its page.
const select = async (name: string) => {
  await connect(name);
  await click('.tab__close');
};

const open = async (names: string[]) => {
  for (const name of names) {
    await connect(name);
  }
};

export const SCENARIOS: Record<string, (messages: Messages) => Promise<void>> = {
  main: async (messages) => {
    await open(['web-prod-01', 'web-staging-01', 'web-staging-02', 'git']);
    await startTunnels(messages);
    await tab('web-prod-01');
  },
  serveurs: async (messages) => {
    await select('web-prod-01');
    await startTunnels(messages);
    await openMenu('api-staging');
    (await find('.menu__item:nth-of-type(2)')).focus();
  },
  connexion: async (messages) => {
    await select('web-prod-01');
    await startTunnels(messages);
    await click('.tool--text', messages.dialog.editTitle);
  },
  cle: async (messages) => {
    await open(['web-prod-01', 'web-staging-01', 'web-staging-02']);
    await startTunnels(messages);
    await connect('git');
    await find('.blocked');
    (document.activeElement as HTMLElement | null)?.blur();
  },
  diffusion: async (messages) => {
    await open(['web-staging-01', 'web-staging-02', 'web-prod-01', 'git']);
    await startTunnels(messages);
    await tab('web-prod-01');
    await tab('web-staging-01');
    // Before splitting: a shell would redraw its prompt after a resize, a recording cannot.
    await click('.icon-button', messages.sidebar.hide);
    await click('.tool', messages.toolbar.split);
    await click('.tool', messages.broadcast.button);
    for (const toggle of Array.from(document.querySelectorAll<HTMLButtonElement>('.tab__broadcast'))) {
      const name = toggle.parentElement?.querySelector('.tab__name')?.textContent ?? '';
      if ((toggle.getAttribute('aria-pressed') === 'true') !== name.startsWith('web-staging')) {
        toggle.click();
        await pause(60);
      }
    }
  },
  // Screens without a mockup.
  accueil: async () => {
    await find('.page__heading');
  },
  contact: async () => {
    await connect('web-staging-01');
    await find('.prompt');
  },
  autrecle: async () => {
    await connect('web-staging-01');
    await find('.prompt');
  },
  motdepasse: async () => {
    await connect('web-staging-01');
    await find('.prompt');
  },
  echec: async () => {
    await connect('web-staging-01');
    await pause(300);
  },
  reglages: async (messages) => {
    await open(['web-staging-01']);
    await click('.tool', messages.toolbar.palette);
    await click('.palette__title', messages.settings.title);
  },
  palette: async (messages) => {
    await open(['web-prod-01']);
    await click('.tool', messages.toolbar.palette);
    await find('.palette');
  },
  supprimer: async (messages) => {
    await openMenu('git');
    await click('.menu__item', messages.connectionRow.delete);
  },
  tunnels: async (messages) => {
    await open(['web-prod-01']);
    await startTunnels(messages);
    await click('.tunnels-badge .tool');
  },
  windows: async (messages) => {
    await open(['web-prod-01', 'web-staging-01']);
    await startTunnels(messages);
    await tab('web-prod-01');
    await click('.tool', messages.toolbar.files);
    await click('.files__toolbar .icon-button', messages.files.upload);
    (await find<HTMLSpanElement>('.files__name', 'deploy.sh')).closest('button')?.click();
  },
};
