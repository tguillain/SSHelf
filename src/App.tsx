import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { importSshConfig, listPrivateKeys, onOpenSettings, openSettingsWindow, setMenuLocale } from './backend';
import { importHosts, summarizeImport } from './connections/fromImportedHost';
import type { Connection } from './connections/types';
import { describeAuth, formatAddress } from './connections/environments';
import { resolveRoute } from './connections/route';
import { useConnections } from './connections/useConnections';
import { formatBackendMessage } from './i18n/backendMessage';
import { useI18n } from './i18n/useI18n';
import { ConnectionDialog, type DialogMode } from './dialogs/ConnectionDialog';
import { SettingsDialog } from './dialogs/SettingsDialog';
import { EmptyState } from './layout/EmptyState';
import { Notices, type Notice } from './layout/Notices';
import { ServerDetail } from './layout/ServerDetail';
import { TabBar } from './layout/TabBar';
import { Toolbar } from './layout/Toolbar';
import { sessionLabel } from './sessions/sessionLabel';
import { useSessions } from './sessions/useSessions';
import { Sidebar } from './sidebar/Sidebar';
import { connectionMenu } from './sidebar/connectionMenu';
import { identityOf } from './ui/identity';
import { raiseLayer } from './ui/layerDom';
import { Overlay } from './ui/Overlay';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { anchorBelow, Menu, type MenuAnchor } from './ui/Menu';
import { matchShortcut } from './terminal/shortcuts';
import { TerminalPane, type OutputRequest } from './terminal/TerminalPane';
import { useFontSize } from './terminal/useFontSize';
import { isMac } from './ui/platform';
import { HostKeyPrompt } from './terminal/HostKeyPrompt';
import { QuestionsPrompt } from './terminal/QuestionsPrompt';
import { SecretPrompt } from './terminal/SecretPrompt';
import { TunnelsBadge } from './tunnels/TunnelsBadge';
import { displayStatus, useTunnels } from './tunnels/useTunnels';
import { useUpdater } from './updates/useUpdater';
import { buildCommands } from './palette/commands';
import { CommandPalette } from './palette/CommandPalette';
import { useSettings } from './settings/useSettings';
import { useShared } from './sharedState';
import type { ImportPlan } from './backup/backup';
import type { SnippetRequest } from './snippets/types';
import { useSnippets } from './snippets/useSnippets';
import { useBroadcast } from './broadcast/useBroadcast';
import type { BroadcastInfo } from './broadcast/BroadcastStatus';

type SettingsTarget = 'open' | 'newSnippet' | 'backup';

const SETTINGS_TABS: Record<SettingsTarget, string> = { open: '', newSnippet: 'newSnippet', backup: 'backup' };

type DialogState = {
  mode: DialogMode;
  initial: Connection | null;
};

const isInsideTerminal = (target: EventTarget | null) => target instanceof Element && target.closest('.xterm') !== null;

export const App = () => {
  const { connections, loadState, storageError, addConnection, updateConnection, removeConnection, mergeConnections } =
    useConnections();
  const sessions = useSessions();
  const { locale, messages, setLocale } = useI18n();
  const { settings, updateSettings } = useSettings();
  const { fontSize, zoomIn, zoomOut, resetZoom } = useFontSize();
  const updater = useUpdater();
  const tunnels = useTunnels((connection) => resolveRoute(connection, connectionsById));
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [settingsView, setSettingsView] = useState<'closed' | SettingsTarget>('closed');
  const isSettingsOpen = settingsView !== 'closed';
  // A window of their own on macOS, a sheet of this one elsewhere.
  const openSettings = (target: SettingsTarget = 'open') => {
    if (!isMac) {
      setSettingsView(target);
      raiseLayer('settings');
      return;
    }
    openSettingsWindow(SETTINGS_TABS[target], messages.settings.title).catch((error: unknown) =>
      console.warn('Could not open the settings', error),
    );
  };
  const openSettingsRef = useRef(openSettings);
  openSettingsRef.current = openSettings;
  const [snippetRequest, setSnippetRequest] = useState<SnippetRequest | null>(null);
  const snippets = useSnippets();
  const broadcast = useBroadcast();
  const toggleBroadcastRef = useRef<() => void>(() => undefined);
  const [outputRequest, setOutputRequest] = useState<OutputRequest | null>(null);
  const [recordingIds, setRecordingIds] = useState<ReadonlySet<string>>(new Set());
  const requestOutputRef = useRef<(kind: OutputRequest['kind']) => void>(() => undefined);
  const [isPaletteOpen, setPaletteOpen] = useState(false);
  const [filesOpenIds, setFilesOpenIds] = useState<ReadonlySet<string>>(new Set());
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [privateKeys, setPrivateKeys] = useState<string[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ connectionId: string | null; anchor: MenuAnchor } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isTabPickerOpen, setTabPickerOpen] = useState(false);
  const [blockedIds, setBlockedIds] = useState<ReadonlySet<string>>(new Set());
  const closeMenu = useCallback(() => setMenu(null), []);

  const connectionsById = useMemo(
    () => new Map(connections.map((connection) => [connection.id, connection])),
    [connections],
  );

  useEffect(() => {
    if (!isMac) {
      return;
    }
    setMenuLocale(locale).catch((error: unknown) => console.warn('Could not translate the menu', error));
  }, [locale]);

  useEffect(() => {
    const unlisten = onOpenSettings(() => openSettingsRef.current());
    return () => {
      void unlisten.then((stop) => stop()).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    listPrivateKeys()
      .then(setPrivateKeys)
      .catch(() => setPrivateKeys([]));
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const shortcut = matchShortcut(event);
      if (shortcut === 'palette') {
        event.preventDefault();
        // An open palette hidden behind another sheet comes forward instead of closing.
        if (!raiseLayer('palette')) {
          setPaletteOpen((isOpen) => !isOpen);
        }
        return;
      }
      if (
        !isMac &&
        event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'k' &&
        !isInsideTerminal(event.target)
      ) {
        event.preventDefault();
        // The search field lives in the sidebar: show it again first.
        updateSettings({ isSidebarHidden: false });
        requestAnimationFrame(() => searchRef.current?.focus());
        return;
      }
      if (shortcut === 'saveOutput') {
        event.preventDefault();
        requestOutputRef.current('save');
        return;
      }
      if (shortcut === 'broadcast') {
        event.preventDefault();
        toggleBroadcastRef.current();
        return;
      }
      if (shortcut === 'settings') {
        event.preventDefault();
        if (isMac) {
          openSettingsRef.current();
        } else if (!raiseLayer('settings')) {
          setSettingsView((view) => (view === 'closed' ? 'open' : 'closed'));
        }
        return;
      }
      if (shortcut === 'zoomIn' || shortcut === 'zoomOut' || shortcut === 'zoomReset') {
        event.preventDefault();
        if (shortcut === 'zoomIn') {
          zoomIn();
        } else if (shortcut === 'zoomOut') {
          zoomOut();
        } else {
          resetZoom();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [zoomIn, zoomOut, resetZoom]);

  const handleImport = async () => {
    try {
      const hosts = await importSshConfig();
      if (hosts.length === 0) {
        setImportMessage(messages.app.importNoHosts);
        return;
      }
      const fresh = importHosts(hosts, connections);
      const added = mergeConnections(fresh);
      if (added === 0) {
        setImportMessage(messages.app.importAllPresent);
        return;
      }
      const summary = summarizeImport(hosts, fresh);
      setImportMessage(
        [
          summary.tunnels > 0 ? messages.app.importedWithTunnels(added, summary.tunnels) : messages.app.imported(added),
          summary.madeLocal > 0 ? messages.app.importMadeLocal(summary.madeLocal) : null,
          summary.skippedForwards > 0 ? messages.app.importSkippedForwards(summary.skippedForwards) : null,
        ]
          .filter(Boolean)
          .join(' · '),
      );
    } catch (error) {
      setImportMessage(messages.app.importFailed(String(error)));
    }
  };

  const importBackup = (plan: ImportPlan) => {
    mergeConnections(plan.connections);
    snippets.addMany(plan.snippets);
  };
  useShared<ImportPlan>('import', importBackup);

  const openServer = (connectionId: string) => {
    setSelectedId(connectionId);
    sessions.open(connectionId);
  };

  const openServerInNewTab = (connectionId: string) => {
    setSelectedId(connectionId);
    sessions.openNew(connectionId);
  };

  // A form being filled in is never replaced, whatever opens another one from in front of it.
  const openDialog = (next: DialogState) => setDialog((current) => current ?? next);

  const openCreateDialog = () => openDialog({ mode: 'create', initial: null });

  const handleSave = (connection: Connection) => {
    const mode = dialog?.mode;
    setDialog(null);
    setSelectedId(connection.id);
    if (mode === 'edit') {
      updateConnection(connection);
      return;
    }
    addConnection(connection);
    sessions.open(connection.id);
  };

  const handleEdit = (connection: Connection) => {
    setSelectedId(connection.id);
    openDialog({ mode: 'edit', initial: connection });
  };

  const handleDuplicate = (connection: Connection) =>
    openDialog({ mode: 'create', initial: { ...connection, name: messages.connectionRow.copyName(connection.name) } });

  const setFilesOpen = (sessionId: string, isOpen: boolean) =>
    setFilesOpenIds((current) => {
      const next = new Set(current);
      if (isOpen) {
        next.add(sessionId);
      } else {
        next.delete(sessionId);
      }
      return next;
    });

  const handleToggleTunnels = (connection: Connection) => {
    const run = tunnels.runs[connection.id];
    if (run && run.status !== 'failed') {
      tunnels.stop(connection.id);
      return;
    }
    void tunnels.start(connection);
  };

  const toggleBroadcast = () => {
    if (broadcast.isOn) {
      broadcast.stop();
      return;
    }
    broadcast.start(
      sessions.sessions
        .filter(
          (session) =>
            session.status === 'connected' && connectionsById.get(session.connectionId)?.environment !== 'prod',
        )
        .map((session) => session.id),
    );
  };
  toggleBroadcastRef.current = toggleBroadcast;

  const requestOutput = (kind: OutputRequest['kind'], sessionId = sessions.activeId) => {
    if (sessionId) {
      setOutputRequest((current) => ({ sessionId, kind, nonce: (current?.nonce ?? 0) + 1 }));
    }
  };
  requestOutputRef.current = (kind) => requestOutput(kind);

  const setBlocked = (sessionId: string, isBlocked: boolean) =>
    setBlockedIds((current) => {
      if (current.has(sessionId) === isBlocked) {
        return current;
      }
      const next = new Set(current);
      if (isBlocked) {
        next.add(sessionId);
      } else {
        next.delete(sessionId);
      }
      return next;
    });

  const setRecording = (sessionId: string, isRecording: boolean) =>
    setRecordingIds((current) => {
      if (current.has(sessionId) === isRecording) {
        return current;
      }
      const next = new Set(current);
      if (isRecording) {
        next.add(sessionId);
      } else {
        next.delete(sessionId);
      }
      return next;
    });

  const broadcastReceivers = broadcast.receivers
    ? new Set(sessions.sessions.filter((session) => broadcast.receivers?.has(session.id)).map((session) => session.id))
    : null;
  const broadcastInfo = (sessionId: string): BroadcastInfo | null => {
    if (!broadcastReceivers) {
      return null;
    }
    const receiving = sessions.sessions.flatMap((session) => {
      const connection = connectionsById.get(session.connectionId);
      return connection && broadcastReceivers.has(session.id) ? [{ connection, session }] : [];
    });
    return {
      isReceiving: broadcastReceivers.has(sessionId),
      names: receiving.map(({ connection, session }) => sessionLabel(connection, session)),
      productionNames: receiving
        .filter(({ connection }) => connection.environment === 'prod')
        .map(({ connection, session }) => sessionLabel(connection, session)),
    };
  };

  const activeSessionId = sessions.activeId;
  const paletteCommands = isPaletteOpen
    ? buildCommands({
        connections,
        sessions: sessions.sessions,
        connectionsById,
        activeSessionId,
        isFilesOpen: activeSessionId !== null && filesOpenIds.has(activeSessionId),
        isSplit: sessions.isSplitRequested,
        theme: settings.theme,
        locale,
        tunnelStatusOf: (connectionId) => tunnels.runs[connectionId]?.status ?? null,
        snippets: snippets.snippets,
        isBroadcasting: broadcast.isOn,
        isRecording: activeSessionId !== null && recordingIds.has(activeSessionId),
        saveOutputShortcut: isMac ? '⌘S' : 'Ctrl+Shift+S',
        isSidebarHidden: settings.isSidebarHidden,
        canSendSnippets: sessions.activeSession?.status === 'connected',
        messages,
        actions: {
          openServer,
          openServerInNewTab,
          toggleSidebar: () => updateSettings({ isSidebarHidden: !settings.isSidebarHidden }),
          toggleTunnels: handleToggleTunnels,
          editServer: handleEdit,
          duplicateServer: handleDuplicate,
          focusTab: sessions.focus,
          closeTab: sessions.close,
          toggleFiles: () => activeSessionId && setFilesOpen(activeSessionId, !filesOpenIds.has(activeSessionId)),
          toggleSplit: sessions.toggleSplit,
          newConnection: openCreateDialog,
          importConfig: () => void handleImport(),
          openSettings: () => openSettings(),
          setTheme: (theme) => updateSettings({ theme }),
          switchLanguage: () => setLocale(locale === 'fr' ? 'en' : 'fr'),
          sendSnippet: (snippet, run) =>
            activeSessionId &&
            setSnippetRequest((current) => ({
              sessionId: activeSessionId,
              command: snippet.command,
              run,
              nonce: (current?.nonce ?? 0) + 1,
            })),
          toggleBroadcast,
          saveOutput: () => requestOutput('save'),
          toggleRecording: () =>
            requestOutput(activeSessionId !== null && recordingIds.has(activeSessionId) ? 'stop' : 'record'),
          openBackup: () => openSettings('backup'),
          newSnippet: () => openSettings('newSnippet'),
        },
      })
    : [];

  const handleDelete = (connectionId: string) => {
    if (tunnels.runs[connectionId]) {
      tunnels.stop(connectionId);
    }
    sessions.closeConnection(connectionId);
    removeConnection(connectionId);
  };

  const activeSession = sessions.activeSession;
  const activeConnection = activeSession ? connectionsById.get(activeSession.connectionId) ?? null : null;
  const hasSessions = sessions.sessions.length > 0;
  const selectedConnection = (selectedId ? connectionsById.get(selectedId) : undefined) ?? connections[0] ?? null;
  const selectedRun = selectedConnection ? tunnels.runs[selectedConnection.id] : undefined;
  const highlightedId = activeConnection?.id ?? selectedConnection?.id ?? null;
  const isActiveBlocked = activeSession !== null && blockedIds.has(activeSession.id);
  const isProduction = activeConnection?.environment === 'prod';

  // Sessions of a server that is being looked at keep its row selected once they are closed.
  const activeConnectionId = activeConnection?.id ?? null;
  useEffect(() => {
    if (activeConnectionId) {
      setSelectedId(activeConnectionId);
    }
  }, [activeConnectionId]);

  // The toolbar list only shows what the server page does not already say about tunnels.
  const hasOtherTunnels = Object.entries(tunnels.runs).some(
    ([connectionId, run]) =>
      hasSessions || connectionId !== selectedConnection?.id || run.status === 'failed' || run.reconnectAttempt !== null,
  );

  const title = (() => {
    if (!activeConnection || !activeSession) {
      return null;
    }
    const state = isActiveBlocked
      ? messages.toolbar.blocked
      : activeSession.status === 'connected'
        ? null
        : messages.status.states[activeSession.status];
    const environment = messages.environments[activeConnection.environment].name;
    const details = [
      messages.status.states[activeSession.status],
      `${activeConnection.user}@${activeConnection.host}:${activeConnection.port}`,
      describeAuth(activeConnection, messages),
    ].join(' · ');
    return (
      <>
        <h1>{sessionLabel(activeConnection, activeSession)}</h1>
        <div title={details}>
          <span className={isProduction ? 'toolbar__environment' : undefined}>{environment}</span>
          {isActiveBlocked ? null : ` · ${formatAddress(activeConnection)}`}
          {state && ` · ${state}`}
        </div>
      </>
    );
  })();

  const menuConnection = menu?.connectionId ? connectionsById.get(menu.connectionId) ?? null : null;
  const deletingConnection = deletingId ? connectionsById.get(deletingId) ?? null : null;
  const menuItems = !menu
    ? []
    : menu.connectionId === null
      ? [
          { kind: 'action' as const, label: messages.sidebar.newConnection, onSelect: openCreateDialog },
          { kind: 'action' as const, label: messages.sidebar.importConfig, onSelect: () => void handleImport() },
        ]
      : menuConnection
        ? connectionMenu({
            connection: menuConnection,
            tunnelStatus: displayStatus(tunnels.runs[menuConnection.id]),
            messages,
            onOpen: () => openServer(menuConnection.id),
            onOpenNew: () => openServerInNewTab(menuConnection.id),
            onToggleTunnels: () => handleToggleTunnels(menuConnection),
            onEdit: () => handleEdit(menuConnection),
            onDuplicate: () => handleDuplicate(menuConnection),
            onDelete: () => setDeletingId(menuConnection.id),
          })
        : [];

  const notices: Notice[] = [
    ...(storageError ? [{ id: 'storage', isError: true, message: messages.status.saveFailed(storageError) }] : []),
    ...(importMessage ? [{ id: 'import', message: importMessage, onDismiss: () => setImportMessage(null) }] : []),
  ];

  const openTabPicker = () => (connections.length > 0 ? setTabPickerOpen(true) : openCreateDialog());

  return (
    <div className="app" data-tone={isProduction ? 'production' : undefined}>
      {!settings.isSidebarHidden && (
        <Sidebar
          connections={connections}
          selectedId={highlightedId}
          menuId={menu?.connectionId ?? null}
          searchRef={searchRef}
          statusOf={(connectionId) =>
            sessions.statusOfConnection(connectionId) === null ||
            sessions.sessions.every((session) => session.connectionId !== connectionId || blockedIds.has(session.id))
              ? null
              : sessions.statusOfConnection(connectionId)
          }
          tunnelStatusOf={(connectionId) => displayStatus(tunnels.runs[connectionId])}
          onOpen={openServer}
          onOpenNew={openServerInNewTab}
          onMenu={(connectionId, anchor) => setMenu({ connectionId, anchor })}
          onAdd={(anchor) => setMenu({ connectionId: null, anchor })}
          onHide={() => updateSettings({ isSidebarHidden: true })}
        />
      )}
      <main className={`workspace${hasSessions ? ' workspace--sessions' : ''}`}>
        <div className="chrome">
          <Toolbar
            title={title}
            isSidebarHidden={settings.isSidebarHidden}
            onShowSidebar={() => updateSettings({ isSidebarHidden: false })}
            sessionActions={
              hasSessions
                ? {
                    isFilesOpen: activeSessionId !== null && filesOpenIds.has(activeSessionId),
                    canShowFiles: activeSessionId !== null && !isActiveBlocked,
                    onToggleFiles: () =>
                      activeSessionId && setFilesOpen(activeSessionId, !filesOpenIds.has(activeSessionId)),
                    isSplit: sessions.isSplitRequested,
                    canSplit: sessions.sessions.length > 1,
                    onToggleSplit: sessions.toggleSplit,
                    isBroadcasting: broadcast.isOn,
                    canBroadcast: broadcast.isOn || sessions.sessions.length > 1,
                    onToggleBroadcast: toggleBroadcast,
                  }
                : null
            }
            serverActions={
              !hasSessions && selectedConnection
                ? {
                    onEdit: () => handleEdit(selectedConnection),
                    onMore: (element) => setMenu({ connectionId: selectedConnection.id, anchor: anchorBelow(element) }),
                  }
                : null
            }
            tunnels={
              hasOtherTunnels ? (
                <TunnelsBadge
                  runs={tunnels.runs}
                  connectionsById={connectionsById}
                  onStop={tunnels.stop}
                  onRetry={(connection) => void tunnels.start(connection)}
                />
              ) : null
            }
            updateState={updater.state}
            onInstallUpdate={updater.install}
            onOpenPalette={() => setPaletteOpen(true)}
            onOpenSettings={() => openSettings()}
          />
          {hasSessions && (
            <TabBar
              sessions={sessions.sessions}
              connectionsById={connectionsById}
              activeId={sessions.activeId}
              onSelect={sessions.focus}
              onClose={sessions.close}
              onNew={openTabPicker}
              broadcastReceivers={broadcastReceivers}
              onToggleBroadcastTab={broadcast.toggleTab}
              recordingIds={recordingIds}
            />
          )}
        </div>
        {hasSessions ? (
          <div className={`workspace__panes${sessions.isSplit ? ' workspace__panes--split' : ''}`}>
            {sessions.sessions.map((session) => {
              const connection = connectionsById.get(session.connectionId);
              if (!connection) {
                return null;
              }
              return (
                <TerminalPane
                  key={session.id}
                  connection={connection}
                  route={resolveRoute(connection, connectionsById)}
                  label={sessionLabel(connection, session)}
                  fontSize={fontSize}
                  onStatusChange={(status) => sessions.setStatus(session.id, status)}
                  isVisible={sessions.visibleIds.includes(session.id)}
                  isFocused={session.id === sessions.activeId}
                  isSplit={sessions.isSplit}
                  onBlockedChange={(isBlocked) => setBlocked(session.id, isBlocked)}
                  onCloseTab={() => sessions.close(session.id)}
                  showFiles={filesOpenIds.has(session.id)}
                  onCloseFiles={() => setFilesOpen(session.id, false)}
                  onFocus={() => sessions.focus(session.id)}
                  snippetRequest={snippetRequest?.sessionId === session.id ? snippetRequest : null}
                  broadcast={broadcastInfo(session.id)}
                  onStopBroadcast={broadcast.stop}
                  onInput={(data) => broadcast.relay(session.id, data)}
                  onWriterChange={(writer) => broadcast.registerWriter(session.id, writer)}
                  outputRequest={outputRequest?.sessionId === session.id ? outputRequest : null}
                  onRecordingChange={(isRecording) => setRecording(session.id, isRecording)}
                />
              );
            })}
          </div>
        ) : selectedConnection ? (
          <ServerDetail
            connection={selectedConnection}
            jumpName={selectedConnection.jumpVia ? connectionsById.get(selectedConnection.jumpVia)?.name ?? null : null}
            run={selectedRun}
            onConnect={() => openServer(selectedConnection.id)}
            onToggleTunnels={() => handleToggleTunnels(selectedConnection)}
          />
        ) : loadState === 'loading' ? null : (
          <EmptyState onNew={openCreateDialog} onImport={handleImport} />
        )}
      </main>
      <Notices notices={notices} />
      {menu && menuItems.length > 0 && (
        <Menu
          label={menuConnection ? messages.connectionRow.actions(menuConnection.name) : messages.sidebar.add}
          items={menuItems}
          anchor={menu.anchor}
          onClose={closeMenu}
        />
      )}
      {deletingConnection && (
        <ConfirmDialog
          title={messages.connectionRow.confirmTitle(deletingConnection.name)}
          text={messages.connectionRow.confirmText}
          confirmLabel={messages.connectionRow.confirmDelete}
          cancelLabel={messages.dialog.cancel}
          onCancel={() => setDeletingId(null)}
          onConfirm={() => {
            setDeletingId(null);
            handleDelete(deletingConnection.id);
          }}
        />
      )}
      {isTabPickerOpen && (
        <CommandPalette
          placeholder={messages.tabs.newTabPrompt}
          commands={connections.map((connection) => ({
            id: `server:new-tab:${connection.id}`,
            group: 'servers' as const,
            title: connection.name,
            subtitle: formatAddress(connection),
            icon: 'server' as const,
            keywords: formatAddress(connection),
            isPrimary: true,
            run: () => openServerInNewTab(connection.id),
          }))}
          onClose={() => setTabPickerOpen(false)}
        />
      )}
      {dialog && (
        <ConnectionDialog
          mode={dialog.mode}
          initial={dialog.initial}
          privateKeys={privateKeys}
          connections={connections}
          onCancel={() => setDialog(null)}
          onSave={handleSave}
        />
      )}
      {/* One per connection that asks: they queue up in the order they arrive. */}
      {Object.entries(tunnels.runs).map(([connectionId, { prompt }]) => {
        const connection = connectionsById.get(connectionId);
        if (!connection || !prompt) {
          return null;
        }
        return (
          <Overlay
            key={`${connectionId}:${identityOf(prompt)}`}
            kind="request"
            onDismiss={
              prompt.kind === 'questions'
                ? () => tunnels.answerQuestions(connection.id, null)
                : prompt.kind === 'secret'
                  ? () => tunnels.cancel(connection.id)
                  : undefined
            }
          >
            {prompt.kind === 'hostKey' ? (
              <HostKeyPrompt
                host={prompt.host}
                algorithm={prompt.algorithm}
                fingerprint={prompt.fingerprint}
                knownAlgorithms={prompt.knownAlgorithms}
                onAnswer={(accept) => tunnels.answerHostKey(connection.id, accept)}
              />
            ) : prompt.kind === 'questions' ? (
              <QuestionsPrompt
                key={prompt.questions.map((question) => question.text).join('\n')}
                server={prompt.server}
                name={prompt.name}
                instructions={prompt.instructions}
                questions={prompt.questions}
                onSubmit={(answers) => tunnels.answerQuestions(connection.id, answers)}
                onCancel={() => tunnels.answerQuestions(connection.id, null)}
              />
            ) : (
              <SecretPrompt
                key={formatBackendMessage(messages.backend, prompt.message)}
                secretKind={prompt.secretKind}
                message={formatBackendMessage(messages.backend, prompt.message)}
                onSubmit={(secret, remember) =>
                  tunnels.submitSecret(connection, prompt.connectionId, secret, remember)
                }
                onCancel={() => tunnels.cancel(connection.id)}
              />
            )}
          </Overlay>
        );
      })}
      {isPaletteOpen && (
        <CommandPalette
          name="palette"
          commands={paletteCommands}
          groupLabels={
            activeConnection && activeSession
              ? { snippets: messages.palette.snippetsFor(sessionLabel(activeConnection, activeSession)) }
              : undefined
          }
          onClose={() => setPaletteOpen(false)}
        />
      )}
      {isSettingsOpen && (
        <SettingsDialog
          fontSize={fontSize}
          onZoomIn={zoomIn}
          onZoomOut={zoomOut}
          onResetZoom={resetZoom}
          snippets={snippets.snippets}
          startWithNewSnippet={settingsView === 'newSnippet'}
          onSaveSnippet={snippets.save}
          onRemoveSnippet={snippets.remove}
          connections={connections}
          highlightBackup={settingsView === 'backup'}
          onImport={importBackup}
          onClose={() => setSettingsView('closed')}
        />
      )}
    </div>
  );
};
