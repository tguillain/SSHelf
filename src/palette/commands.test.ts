import { describe, expect, it, vi } from 'vitest';
import type { Connection } from '../connections/types';
import { en } from '../i18n/en';
import type { Session } from '../sessions/useSessions';
import { buildCommands, rankCommands, type PaletteActions, type PaletteContext } from './commands';

const vps: Connection = {
  id: 'vps',
  name: 'VPS Hostinger',
  user: 'thomas',
  host: '2.24.46.20',
  port: 22,
  environment: 'perso',
  auth: 'key',
  keyName: 'id_ed25519',
  tunnels: [{ id: 't', localPort: 2222, remoteHost: 'localhost', remotePort: 22 }],
};
const web: Connection = { ...vps, id: 'web', name: 'web-prod-02', user: 'deploy', host: '10.0.1.22', tunnels: [] };
const session: Session = { id: 's1', connectionId: 'vps', ordinal: 1, status: 'connected' };

const context = (overrides: Partial<PaletteContext> = {}): PaletteContext => {
  const mocks = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
  const actions = new Proxy(
    {},
    {
      get: (_target, name) => {
        const existing = mocks.get(name) ?? vi.fn();
        mocks.set(name, existing);
        return existing;
      },
    },
  ) as unknown as PaletteActions;
  return {
    connections: [vps, web],
    sessions: [session],
    connectionsById: new Map([
      ['vps', vps],
      ['web', web],
    ]),
    activeSessionId: 's1',
    isFilesOpen: false,
    isSplit: false,
    theme: 'system',
    locale: 'en',
    tunnelStatusOf: () => null,
    snippets: [],
    isBroadcasting: false,
    isRecording: false,
    saveOutputShortcut: '⌘S',
    isSidebarHidden: false,
    canSendSnippets: true,
    messages: en,
    actions,
    ...overrides,
  };
};

const titles = (sections: ReturnType<typeof rankCommands>) => sections.map((section) => [section.key, section.items.map((item) => item.command.title)]);

describe('palette commands', () => {
  it('shows recent items first, then tabs, servers and actions, without secondary commands', () => {
    const commands = buildCommands(context());
    const sections = rankCommands(commands, '', ['action:settings', 'server:open:web', 'gone:id']);
    expect(sections.map((section) => section.key)).toEqual(['recent', 'tabs', 'servers', 'actions']);
    expect(sections[0].items.map((item) => item.command.title)).toEqual(['Settings', 'web-prod-02']);
    const servers = sections.find((section) => section.key === 'servers');
    expect(servers?.items.map((item) => item.command.title)).toEqual(['VPS Hostinger']);
    const all = sections.flatMap((section) => section.items.map((item) => item.command.title));
    expect(all).not.toContain('Edit VPS Hostinger');
  });

  it('finds a server and its secondary commands when typing, best section first', () => {
    const sections = rankCommands(buildCommands(context()), 'vps', []);
    expect(sections[0].key).toBe('servers');
    expect(sections[0].items[0].command.title).toBe('VPS Hostinger');
    expect(sections[0].items.map((item) => item.command.title)).toContain('Start tunnels of VPS Hostinger');
  });

  it('matches servers by address too, and highlights only the title', () => {
    const [servers] = rankCommands(buildCommands(context()), 'deploy', []);
    expect(servers.items[0].command.title).toBe('web-prod-02');
    expect(servers.items[0].indices).toEqual([]);
  });

  it('offers to stop tunnels that are running, and only shows Split with two tabs', () => {
    const running = buildCommands(context({ tunnelStatusOf: () => 'on' }));
    expect(running.map((command) => command.title)).toContain('Stop tunnels of VPS Hostinger');
    expect(running.some((command) => command.id === 'action:split')).toBe(false);
    const twoTabs = buildCommands(context({ sessions: [session, { ...session, id: 's2', ordinal: 2 }] }));
    expect(twoTabs.some((command) => command.id === 'action:split')).toBe(true);
  });

  it('never offers to delete a server', () => {
    const ids = buildCommands(context()).map((command) => command.id);
    expect(ids.some((id) => id.includes('delete'))).toBe(false);
  });

  it('opens a server in a new tab with the alternate action', () => {
    const ctx = context();
    const [open] = buildCommands(ctx).filter((command) => command.id === 'server:open:vps');
    open.runAlternate?.();
    expect(ctx.actions.openServerInNewTab).toHaveBeenCalledWith('vps');
  });

  it('says nothing matches with no results', () => {
    expect(titles(rankCommands(buildCommands(context()), 'zzzz', []))).toEqual([]);
  });

  describe('snippets', () => {
    const logs = { id: 'n1', name: 'Follow nginx logs', command: 'tail -f /var/log/nginx/error.log' };
    const script = { id: 'n2', name: 'Deploy', command: 'cd /srv/app\ngit pull' };

    it('lists snippets after tabs, pasting on Enter and running on the alternate key', () => {
      const actions = context().actions;
      const commands = buildCommands(context({ snippets: [logs, script], actions }));
      const sections = rankCommands(commands, '', []);
      expect(sections.map((section) => section.key)).toEqual(['tabs', 'snippets', 'servers', 'actions']);
      const deploy = commands.find((command) => command.id === 'snippet:n2');
      expect(deploy?.subtitle).toBe('cd /srv/app');
      deploy?.run();
      deploy?.runAlternate?.();
      expect(actions.sendSnippet).toHaveBeenNthCalledWith(1, script, false);
      expect(actions.sendSnippet).toHaveBeenNthCalledWith(2, script, true);
    });

    it('finds a snippet by its command', () => {
      const sections = rankCommands(buildCommands(context({ snippets: [logs, script] })), 'nginx', []);
      expect(sections[0].key).toBe('snippets');
      expect(sections[0].items[0].command.title).toBe('Follow nginx logs');
    });

    it('hides snippets when no terminal is connected, but keeps the New snippet action', () => {
      const commands = buildCommands(context({ snippets: [logs], canSendSnippets: false }));
      expect(commands.some((command) => command.group === 'snippets')).toBe(false);
      expect(commands.some((command) => command.id === 'action:new-snippet')).toBe(true);
    });
  });

  it('offers broadcast once two tabs are open, and puts Stop first while it is on', () => {
    const second: Session = { id: 's2', connectionId: 'web', ordinal: 1, status: 'connected' };
    expect(buildCommands(context()).some((command) => command.id === 'action:broadcast')).toBe(false);
    const start = buildCommands(context({ sessions: [session, second] })).find((command) => command.id === 'action:broadcast');
    expect(start).toMatchObject({ title: 'Type in several tabs at once', isPrimary: false });
    const stop = buildCommands(context({ sessions: [session, second], isBroadcasting: true })).find(
      (command) => command.id === 'action:broadcast',
    );
    expect(stop).toMatchObject({ title: 'Stop typing in several tabs', isPrimary: true });
  });

  it('offers saving and recording the active tab, with Stop first while it records', () => {
    const save = buildCommands(context()).find((command) => command.id === 'action:save-output');
    expect(save).toMatchObject({ title: 'Save output of VPS Hostinger…', hint: '⌘S' });
    const record = buildCommands(context({ isRecording: true })).find((command) => command.id === 'action:record-output');
    expect(record).toMatchObject({ title: 'Stop recording VPS Hostinger', isPrimary: true });
    expect(buildCommands(context({ activeSessionId: null })).some((command) => command.id === 'action:save-output')).toBe(false);
  });
});
