import { useEffect, useMemo, useRef, useState } from 'react';
import { importSshConfig, listPrivateKeys, onOpenSettings, setMenuLocale } from './backend';
import { importHosts, summarizeImport } from './connections/fromImportedHost';
import type { Connection } from './connections/types';
import { resolveRoute } from './connections/route';
import { useConnections } from './connections/useConnections';
import { formatBackendMessage } from './i18n/backendMessage';
import { useI18n } from './i18n/useI18n';
import { ConnectionDialog, type DialogMode } from './dialogs/ConnectionDialog';
import { SettingsDialog } from './dialogs/SettingsDialog';
import { EmptyState } from './layout/EmptyState';
import { StatusBar } from './layout/StatusBar';
import { TabBar } from './layout/TabBar';
import { TitleBar } from './layout/TitleBar';
import { sessionLabel } from './sessions/sessionLabel';
import { useSessions } from './sessions/useSessions';
import { Sidebar } from './sidebar/Sidebar';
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
import type { SnippetRequest } from './snippets/types';
import { useSnippets } from './snippets/useSnippets';
import { useBroadcast } from './broadcast/useBroadcast';
import type { BroadcastInfo } from './broadcast/BroadcastBanner';

const RECENT_COUNT = 3;

type DialogState = {
  mode: DialogMode;
  initial: Connection | null;
};

const isInsideTerminal = (target: EventTarget | null) => target instanceof Element && target.closest('.xterm') !== null;

export const App = () => {
  const { connections, storageError, addConnection, updateConnection, removeConnection, mergeConnections } =
    useConnections();
  const sessions = useSessions();
  const { locale, messages, setLocale } = useI18n();
  const { settings, updateSettings } = useSettings();
  const { fontSize, zoomIn, zoomOut, resetZoom } = useFontSize();
  const updater = useUpdater();
  const tunnels = useTunnels((connection) => resolveRoute(connection, connectionsById));
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [settingsView, setSettingsView] = useState<'closed' | 'open' | 'newSnippet' | 'backup'>('closed');
  const isSettingsOpen = settingsView !== 'closed';
  const setSettingsOpen = (isOpen: boolean) => setSettingsView(isOpen ? 'open' : 'closed');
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
    const unlisten = onOpenSettings(() => setSettingsOpen(true));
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
        setPaletteOpen((isOpen) => !isOpen);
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
        searchRef.current?.focus();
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
        setSettingsView((view) => (view === 'closed' ? 'open' : 'closed'));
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

  const openCreateDialog = () => setDialog({ mode: 'create', initial: null });

  const handleSave = (connection: Connection) => {
    const mode = dialog?.mode;
    setDialog(null);
    if (mode === 'edit') {
      updateConnection(connection);
      return;
    }
    addConnection(connection);
    sessions.open(connection.id);
  };

  const handleEdit = (connection: Connection) => setDialog({ mode: 'edit', initial: connection });

  const handleDuplicate = (connection: Connection) =>
    setDialog({ mode: 'create', initial: { ...connection, name: messages.connectionRow.copyName(connection.name) } });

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
        canSendSnippets: sessions.activeSession?.status === 'connected',
        messages,
        actions: {
          openServer: sessions.open,
          openServerInNewTab: sessions.openNew,
          toggleTunnels: handleToggleTunnels,
          editServer: handleEdit,
          duplicateServer: handleDuplicate,
          focusTab: sessions.focus,
          closeTab: sessions.close,
          toggleFiles: () => activeSessionId && setFilesOpen(activeSessionId, !filesOpenIds.has(activeSessionId)),
          toggleSplit: sessions.toggleSplit,
          newConnection: openCreateDialog,
          importConfig: () => void handleImport(),
          openSettings: () => setSettingsOpen(true),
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
          openBackup: () => setSettingsView('backup'),
          newSnippet: () => {
            setSettingsView('newSnippet');
          },
        },
      })
    : [];

  const promptedTunnel = Object.entries(tunnels.runs).find(([, run]) => run.prompt !== null);
  const promptedConnection = promptedTunnel ? connectionsById.get(promptedTunnel[0]) ?? null : null;
  const tunnelPrompt = promptedTunnel?.[1].prompt ?? null;

  const handleDelete = (connectionId: string) => {
    if (tunnels.runs[connectionId]) {
      tunnels.stop(connectionId);
    }
    sessions.closeConnection(connectionId);
    removeConnection(connectionId);
  };

  const activeSession = sessions.activeSession;
  const activeConnection = activeSession ? connectionsById.get(activeSession.connectionId) ?? null : null;
  const activeStatus = activeSession?.status ?? null;

  return (
    <div className="app">
      <TitleBar subtitle={activeConnection ? `${activeConnection.user}@${activeConnection.name}` : messages.app.noSession} />
      <div className="app__body">
        <Sidebar
          connections={connections}
          activeConnectionId={activeSession?.connectionId ?? null}
          searchRef={searchRef}
          statusOf={sessions.statusOfConnection}
          tunnelStatusOf={(connectionId) => displayStatus(tunnels.runs[connectionId])}
          importMessage={importMessage}
          onOpen={sessions.open}
          onOpenNew={sessions.openNew}
          onDelete={handleDelete}
          onEdit={handleEdit}
          onDuplicate={handleDuplicate}
          onToggleTunnels={handleToggleTunnels}
          onNew={openCreateDialog}
          onImport={handleImport}
          onOpenPalette={() => setPaletteOpen(true)}
        />
        <main className="workspace">
          <TabBar
            sessions={sessions.sessions}
            connectionsById={connectionsById}
            activeId={sessions.activeId}
            isSplitRequested={sessions.isSplitRequested}
            onSelect={sessions.focus}
            onClose={sessions.close}
            onNew={openCreateDialog}
            onToggleSplit={sessions.toggleSplit}
            isFilesOpen={sessions.activeId !== null && filesOpenIds.has(sessions.activeId)}
            onToggleFiles={() =>
              sessions.activeId && setFilesOpen(sessions.activeId, !filesOpenIds.has(sessions.activeId))
            }
            broadcastReceivers={broadcastReceivers}
            onToggleBroadcast={toggleBroadcast}
            onToggleBroadcastTab={broadcast.toggleTab}
            recordingIds={recordingIds}
          />
          {sessions.sessions.length > 0 ? (
            <div className="workspace__panes">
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
                    showHeader={sessions.isSplit}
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
          ) : (
            <EmptyState
              recents={connections.slice(0, RECENT_COUNT)}
              onOpen={sessions.open}
              onNew={openCreateDialog}
              onImport={handleImport}
            />
          )}
          <StatusBar
            connection={activeConnection}
            status={activeStatus}
            connectionCount={connections.length}
            storageError={storageError}
            updateState={updater.state}
            onInstallUpdate={updater.install}
            onOpenSettings={() => setSettingsOpen(true)}
            tunnels={
              <TunnelsBadge
                runs={tunnels.runs}
                connectionsById={connectionsById}
                onStop={tunnels.stop}
                onRetry={(connection) => void tunnels.start(connection)}
              />
            }
          />
        </main>
      </div>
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
      {promptedConnection && tunnelPrompt && (
        <div className="overlay">
          {tunnelPrompt.kind === 'hostKey' ? (
            <HostKeyPrompt
              host={tunnelPrompt.host}
              algorithm={tunnelPrompt.algorithm}
              fingerprint={tunnelPrompt.fingerprint}
              onAnswer={(accept) => tunnels.answerHostKey(promptedConnection.id, accept)}
            />
          ) : tunnelPrompt.kind === 'questions' ? (
            <QuestionsPrompt
              key={tunnelPrompt.questions.map((question) => question.text).join('\n')}
              server={tunnelPrompt.server}
              name={tunnelPrompt.name}
              instructions={tunnelPrompt.instructions}
              questions={tunnelPrompt.questions}
              onSubmit={(answers) => tunnels.answerQuestions(promptedConnection.id, answers)}
              onCancel={() => tunnels.answerQuestions(promptedConnection.id, null)}
            />
          ) : (
            <SecretPrompt
              key={formatBackendMessage(messages.backend, tunnelPrompt.message)}
              secretKind={tunnelPrompt.secretKind}
              message={formatBackendMessage(messages.backend, tunnelPrompt.message)}
              onSubmit={(secret, remember) =>
                tunnels.submitSecret(promptedConnection, tunnelPrompt.connectionId, secret, remember)
              }
              onCancel={() => tunnels.cancel(promptedConnection.id)}
            />
          )}
        </div>
      )}
      {isPaletteOpen && (
        <CommandPalette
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
          onImport={(plan) => {
            mergeConnections(plan.connections);
            snippets.addMany(plan.snippets);
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
};
