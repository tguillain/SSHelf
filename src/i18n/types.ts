import type { AuthMethod, Environment } from '../connections/types';
import type { SessionStatus } from '../sessions/useSessions';
import type { ThemePreference } from '../settings/types';
import type { BackendMessageFormatters } from './backendMessage';

export type Locale = 'fr' | 'en';

export type Messages = {
  app: {
    noSession: string;
    importNoHosts: string;
    importAllPresent: string;
    imported: (count: number) => string;
    importFailed: (detail: string) => string;
  };
  titleBar: {
    minimize: string;
    maximize: string;
    close: string;
  };
  tabs: {
    label: string;
    close: (name: string) => string;
    newConnection: string;
    split: string;
    files: string;
  };
  empty: {
    noOpenSession: string;
    noOpenSessionHint: string;
    welcome: string;
    welcomeHint: string;
    addServer: string;
    importConfig: string;
  };
  status: {
    states: Record<SessionStatus, string>;
    noActiveSession: string;
    saveFailed: (detail: string) => string;
    savedServers: (count: number) => string;
    switchLanguage: string;
    openSettings: (shortcut: string) => string;
  };
  settings: {
    title: string;
    close: string;
    appearance: string;
    theme: string;
    themes: Record<ThemePreference, string>;
    themeHelp: string;
    terminal: string;
    fontSize: string;
    fontSizeValue: (size: number) => string;
    fontSizeDecrease: string;
    fontSizeIncrease: string;
    fontSizeReset: string;
    fontSizeHelp: (zoomIn: string, zoomOut: string) => string;
    clipboard: string;
    copyOnSelect: string;
    copyOnSelectHelp: string;
    rightClickPaste: string;
    rightClickPasteHelp: string;
    language: string;
  };
  sidebar: {
    searchLabel: string;
    searchPlaceholder: string;
    newConnection: string;
    listLabel: string;
    noServers: string;
    noMatch: (query: string) => string;
    importConfig: string;
  };
  connectionRow: {
    states: Record<SessionStatus, string>;
    connectTo: (address: string, modifier: string) => string;
    delete: (name: string) => string;
    confirmDelete: (name: string) => string;
    deleteTitle: string;
    clickAgainToDelete: string;
    deleteQuestion: string;
    edit: (name: string) => string;
    editTitle: string;
    duplicate: (name: string) => string;
    duplicateTitle: string;
    copyName: (name: string) => string;
    newSession: (name: string) => string;
    newSessionTitle: (modifier: string) => string;
    tunnels: (name: string) => string;
    tunnelStates: Record<'off' | 'connecting' | 'on' | 'failed', string>;
  };
  files: {
    title: string;
    close: string;
    parent: string;
    refresh: string;
    newFolder: string;
    showHidden: string;
    hideHidden: string;
    notConnected: string;
    loading: string;
    empty: string;
    newFolderPlaceholder: string;
    create: string;
    cancel: string;
    rename: string;
    renameLabel: (name: string) => string;
    save: string;
    delete: string;
    confirmDeleteFile: (name: string) => string;
    confirmDeleteFolder: (name: string) => string;
    confirmDelete: string;
    invalidName: string;
    failed: (detail: string) => string;
    link: string;
    listLabel: (path: string) => string;
  };
  tunnels: {
    count: (count: number) => string;
    listTitle: string;
    copyAddress: (address: string) => string;
    copied: string;
    stop: (name: string) => string;
    stopLabel: string;
    retryLabel: string;
    failed: (name: string) => string;
    portFailed: (port: number, detail: string) => string;
    via: (name: string, target: string) => string;
  };
  environments: Record<Environment, { name: string; badge: string }>;
  auth: {
    methods: Record<AuthMethod, string>;
    password: string;
    agent: string;
    key: (keyName: string) => string;
  };
  dialog: {
    title: string;
    editTitle: string;
    close: string;
    name: string;
    namePlaceholder: string;
    host: string;
    hostPlaceholder: string;
    port: string;
    user: string;
    userCaseWarning: (lowercase: string) => string;
    group: string;
    authentication: string;
    privateKey: string;
    passwordHelp: string;
    agentHelp: string;
    tunnels: string;
    tunnelsHelp: string;
    tunnelLocal: string;
    tunnelRemote: string;
    tunnelRemotePort: string;
    tunnelLocalPortLabel: (index: number) => string;
    tunnelRemoteHostLabel: (index: number) => string;
    tunnelRemotePortLabel: (index: number) => string;
    addTunnel: string;
    removeTunnel: (index: number) => string;
    tunnelDuplicatePort: (port: number) => string;
    cancel: string;
    save: string;
    update: string;
  };
  terminal: {
    productionWarning: string;
    retryHint: string;
    cancelled: string;
    authHelp: {
      title: string;
      username: (user: string) => string;
      usernameCase: (user: string, lowercase: string) => string;
      authorizedKey: (keyName: string, user: string) => string;
      authorizedKeyAgent: (user: string) => string;
      otherKey: string;
      agentEmpty: string;
    };
    searchPlaceholder: string;
    searchPrevious: string;
    searchNext: string;
    searchClose: string;
  };
  hostKey: {
    title: (host: string) => string;
    text: string;
    algorithm: string;
    fingerprint: string;
    refuse: string;
    trust: string;
  };
  secret: {
    password: string;
    passphrase: string;
    remember: string;
    cancel: string;
    connect: string;
  };
  update: {
    available: (version: string) => string;
    installHint: string;
    installing: (percent: number | null) => string;
    failed: string;
  };
  backend: BackendMessageFormatters;
};
