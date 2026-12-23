import type { Connection } from '../connections/types';
import type { Locale, Messages } from '../i18n/types';
import type { Session } from '../sessions/useSessions';
import { sessionLabel } from '../sessions/sessionLabel';
import type { ThemePreference } from '../settings/types';
import type { Snippet } from '../snippets/types';
import type { TunnelStatus } from '../tunnels/useTunnels';
import type { IconName } from '../ui/Icon';
import { fuzzyMatch } from './fuzzy';

export type CommandGroup = 'servers' | 'tabs' | 'snippets' | 'actions';

export type Command = {
  id: string;
  group: CommandGroup;
  title: string;
  subtitle?: string;
  hint?: string;
  enterHint?: string;
  alternateHint?: string;
  icon: IconName;
  keywords?: string;
  isPrimary: boolean;
  run: () => void;
  runAlternate?: () => void;
};

export type PaletteActions = {
  openServer: (connectionId: string) => void;
  openServerInNewTab: (connectionId: string) => void;
  toggleTunnels: (connection: Connection) => void;
  editServer: (connection: Connection) => void;
  duplicateServer: (connection: Connection) => void;
  focusTab: (sessionId: string) => void;
  closeTab: (sessionId: string) => void;
  toggleFiles: () => void;
  toggleSplit: () => void;
  newConnection: () => void;
  importConfig: () => void;
  openSettings: () => void;
  setTheme: (theme: ThemePreference) => void;
  switchLanguage: () => void;
  sendSnippet: (snippet: Snippet, run: boolean) => void;
  newSnippet: () => void;
  toggleBroadcast: () => void;
  openBackup: () => void;
  toggleSidebar: () => void;
  saveOutput: () => void;
  toggleRecording: () => void;
};

export type PaletteContext = {
  connections: Connection[];
  sessions: Session[];
  connectionsById: Map<string, Connection>;
  activeSessionId: string | null;
  isFilesOpen: boolean;
  isSplit: boolean;
  theme: ThemePreference;
  locale: Locale;
  tunnelStatusOf: (connectionId: string) => TunnelStatus | null;
  snippets: Snippet[];
  isBroadcasting: boolean;
  isRecording: boolean;
  saveOutputShortcut: string;
  canSendSnippets: boolean;
  isSidebarHidden: boolean;
  messages: Messages;
  actions: PaletteActions;
};

const THEMES: ThemePreference[] = ['system', 'light', 'dark'];

export const buildCommands = (context: PaletteContext): Command[] => {
  const { actions, messages } = context;
  const text = messages.palette;
  const commands: Command[] = [];

  for (const connection of context.connections) {
    const address = `${connection.user}@${connection.host}${connection.port === 22 ? '' : `:${connection.port}`}`;
    commands.push({
      id: `server:open:${connection.id}`,
      group: 'servers',
      title: connection.name,
      subtitle: address,
      hint: text.connect,
      icon: 'server',
      keywords: address,
      isPrimary: true,
      run: () => actions.openServer(connection.id),
      runAlternate: () => actions.openServerInNewTab(connection.id),
    });
    commands.push({
      id: `server:new-tab:${connection.id}`,
      group: 'servers',
      title: text.newTab(connection.name),
      icon: 'plus',
      isPrimary: false,
      run: () => actions.openServerInNewTab(connection.id),
    });
    const tunnelCount = connection.tunnels?.length ?? 0;
    if (tunnelCount > 0) {
      const status = context.tunnelStatusOf(connection.id);
      const isRunning = status === 'on' || status === 'connecting';
      commands.push({
        id: `server:tunnels:${connection.id}`,
        group: 'servers',
        title: isRunning ? text.stopTunnels(connection.name) : text.startTunnels(connection.name),
        hint: messages.tunnels.count(tunnelCount),
        icon: 'tunnel',
        keywords: text.tunnelKeywords,
        isPrimary: false,
        run: () => actions.toggleTunnels(connection),
      });
    }
    commands.push({
      id: `server:edit:${connection.id}`,
      group: 'servers',
      title: text.editServer(connection.name),
      icon: 'edit',
      isPrimary: false,
      run: () => actions.editServer(connection),
    });
    commands.push({
      id: `server:duplicate:${connection.id}`,
      group: 'servers',
      title: text.duplicateServer(connection.name),
      icon: 'copy',
      isPrimary: false,
      run: () => actions.duplicateServer(connection),
    });
  }

  for (const session of context.sessions) {
    const connection = context.connectionsById.get(session.connectionId);
    if (!connection) {
      continue;
    }
    const label = `${connection.user}@${sessionLabel(connection, session)}`;
    commands.push({
      id: `tab:focus:${session.id}`,
      group: 'tabs',
      title: label,
      hint: messages.status.states[session.status],
      icon: 'terminal',
      isPrimary: true,
      run: () => actions.focusTab(session.id),
    });
    commands.push({
      id: `tab:close:${session.id}`,
      group: 'tabs',
      title: text.closeTab(label),
      icon: 'close',
      isPrimary: false,
      run: () => actions.closeTab(session.id),
    });
  }

  if (context.activeSessionId) {
    commands.push({
      id: 'action:files',
      group: 'actions',
      title: context.isFilesOpen ? text.hideFiles : text.showFiles,
      icon: 'folder',
      keywords: text.filesKeywords,
      isPrimary: true,
      run: actions.toggleFiles,
    });
  }
  if (context.sessions.length > 1) {
    commands.push({
      id: 'action:split',
      group: 'actions',
      title: context.isSplit ? text.unsplit : text.split,
      icon: 'split',
      isPrimary: true,
      run: actions.toggleSplit,
    });
  }
  if (context.canSendSnippets) {
    for (const snippet of context.snippets) {
      commands.push({
        id: `snippet:${snippet.id}`,
        group: 'snippets',
        title: snippet.name,
        subtitle: snippet.command.split('\n')[0],
        hint: text.pasteSnippet,
        enterHint: text.hintPaste,
        alternateHint: text.hintPasteAndRun,
        icon: 'snippet',
        keywords: snippet.command,
        isPrimary: true,
        run: () => actions.sendSnippet(snippet, false),
        runAlternate: () => actions.sendSnippet(snippet, true),
      });
    }
  }
  const activeSession = context.sessions.find((session) => session.id === context.activeSessionId);
  const activeConnection = activeSession && context.connectionsById.get(activeSession.connectionId);
  if (activeSession && activeConnection) {
    const label = sessionLabel(activeConnection, activeSession);
    commands.push(
      {
        id: 'action:save-output',
        group: 'actions',
        title: text.saveOutput(label),
        hint: context.saveOutputShortcut,
        icon: 'download',
        keywords: text.outputKeywords,
        isPrimary: false,
        run: actions.saveOutput,
      },
      {
        id: 'action:record-output',
        group: 'actions',
        title: context.isRecording ? text.stopRecording(label) : text.recordOutput(label),
        icon: 'record',
        keywords: text.outputKeywords,
        isPrimary: context.isRecording,
        run: actions.toggleRecording,
      },
    );
  }
  if (context.isBroadcasting || context.sessions.length > 1) {
    commands.push({
      id: 'action:broadcast',
      group: 'actions',
      title: context.isBroadcasting ? text.broadcastStop : text.broadcastStart,
      icon: 'broadcast',
      keywords: text.broadcastKeywords,
      isPrimary: context.isBroadcasting,
      run: actions.toggleBroadcast,
    });
  }
  commands.push(
    { id: 'action:new-snippet', group: 'actions', title: text.newSnippet, icon: 'snippet', keywords: text.snippetKeywords, isPrimary: false, run: actions.newSnippet },
    { id: 'action:new-connection', group: 'actions', title: messages.sidebar.newConnection, icon: 'plus', isPrimary: true, run: actions.newConnection },
    { id: 'action:import', group: 'actions', title: messages.sidebar.importConfig, icon: 'download', isPrimary: true, run: actions.importConfig },
    { id: 'action:backup', group: 'actions', title: text.backup, icon: 'download', keywords: text.backupKeywords, isPrimary: false, run: actions.openBackup },
    { id: 'action:settings', group: 'actions', title: messages.settings.title, icon: 'settings', isPrimary: true, run: actions.openSettings },
  );
  for (const theme of THEMES) {
    if (theme !== context.theme) {
      commands.push({
        id: `action:theme:${theme}`,
        group: 'actions',
        title: text.theme(messages.settings.themes[theme]),
        icon: 'eye',
        isPrimary: false,
        run: () => actions.setTheme(theme),
      });
    }
  }
  commands.push({
    id: 'action:sidebar',
    group: 'actions',
    title: context.isSidebarHidden ? messages.sidebar.show : messages.sidebar.hide,
    icon: 'sidebar',
    isPrimary: false,
    run: actions.toggleSidebar,
  });
  commands.push({
    id: 'action:language',
    group: 'actions',
    title: messages.status.switchLanguage,
    icon: 'settings',
    keywords: text.languageKeywords,
    isPrimary: false,
    run: actions.switchLanguage,
  });
  return commands;
};

export type RankedCommand = {
  command: Command;
  indices: number[];
};

export type Section = {
  key: CommandGroup | 'recent';
  items: RankedCommand[];
};

const GROUP_ORDER: CommandGroup[] = ['servers', 'tabs', 'snippets', 'actions'];
const PER_GROUP_LIMIT = 8;

export const rankCommands = (commands: Command[], query: string, recentIds: string[]): Section[] => {
  if (query.trim() === '') {
    const byId = new Map(commands.map((command) => [command.id, command]));
    const recent = recentIds.flatMap((id) => {
      const command = byId.get(id);
      return command ? [{ command, indices: [] }] : [];
    });
    const shown = new Set(recent.map((item) => item.command.id));
    const rest = (group: CommandGroup) =>
      commands
        .filter((command) => command.group === group && command.isPrimary && !shown.has(command.id))
        .map((command) => ({ command, indices: [] }));
    return [
      { key: 'recent' as const, items: recent },
      { key: 'tabs' as const, items: rest('tabs') },
      { key: 'snippets' as const, items: rest('snippets') },
      { key: 'servers' as const, items: rest('servers') },
      { key: 'actions' as const, items: rest('actions') },
    ].filter((section) => section.items.length > 0);
  }

  const scored = commands.flatMap((command) => {
    const searchable = command.keywords ? `${command.title} ${command.keywords}` : command.title;
    const match = fuzzyMatch(query, searchable);
    if (!match) {
      return [];
    }
    const bonus = command.isPrimary ? 3 : 0;
    return [{ command, score: match.score + bonus, indices: match.indices.filter((index) => index < command.title.length) }];
  });
  return GROUP_ORDER.map((group) => {
    const items = scored
      .filter((item) => item.command.group === group)
      .sort((left, right) => right.score - left.score)
      .slice(0, PER_GROUP_LIMIT);
    return { key: group, items, best: items[0]?.score ?? -Infinity };
  })
    .filter((section) => section.items.length > 0)
    .sort((left, right) => right.best - left.best)
    .map(({ key, items }) => ({ key, items: items.map(({ command, indices }) => ({ command, indices })) }));
};
