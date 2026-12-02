import { ENVIRONMENT_COLORS } from '../connections/environments';
import type { Connection } from '../connections/types';
import { useI18n } from '../i18n/useI18n';
import { sessionLabel } from '../sessions/sessionLabel';
import type { Session } from '../sessions/useSessions';
import { BROADCAST_SHORTCUT } from '../broadcast/BroadcastBanner';
import { Icon } from '../ui/Icon';

type TabBarProps = {
  sessions: Session[];
  connectionsById: Map<string, Connection>;
  activeId: string | null;
  isSplitRequested: boolean;
  onSelect: (sessionId: string) => void;
  onClose: (sessionId: string) => void;
  onNew: () => void;
  onToggleSplit: () => void;
  isFilesOpen: boolean;
  onToggleFiles: () => void;
  broadcastReceivers: ReadonlySet<string> | null;
  onToggleBroadcast: () => void;
  onToggleBroadcastTab: (sessionId: string) => void;
  recordingIds: ReadonlySet<string>;
};

export const TabBar = ({
  sessions,
  connectionsById,
  activeId,
  isSplitRequested,
  onSelect,
  onClose,
  onNew,
  onToggleSplit,
  isFilesOpen,
  onToggleFiles,
  broadcastReceivers,
  onToggleBroadcast,
  onToggleBroadcastTab,
  recordingIds,
}: TabBarProps) => {
  const { messages } = useI18n();

  return (
  <div className="tabbar">
    <div className="tabbar__tabs" role="tablist" aria-label={messages.tabs.label}>
      {sessions.map((session) => {
        const connection = connectionsById.get(session.connectionId);
        if (!connection) {
          return null;
        }
        const isActive = session.id === activeId;
        const label = sessionLabel(connection, session);
        const isReceiving = broadcastReceivers?.has(session.id) ?? false;
        return (
          <div
            key={session.id}
            className={`tab${isActive ? ' tab--active' : ''}${isReceiving ? ' tab--broadcast' : ''}`}
          >
            {broadcastReceivers && (
              <button
                type="button"
                className="tab__broadcast"
                aria-pressed={isReceiving}
                aria-label={messages.broadcast.tabToggle(label, isReceiving)}
                title={messages.broadcast.tabToggle(label, isReceiving)}
                onClick={() => onToggleBroadcastTab(session.id)}
              >
                <Icon name={isReceiving ? 'broadcast' : 'square'} size={13} />
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={isActive}
              className="tab__select"
              onClick={() => onSelect(session.id)}
              onAuxClick={(event) => event.button === 1 && onClose(session.id)}
            >
              <span className="tab__dot" style={{ background: ENVIRONMENT_COLORS[connection.environment] }} />
              <span className="tab__name">{label}</span>
              {recordingIds.has(session.id) && (
                <span className="tab__recording" role="img" aria-label={messages.output.recordingTab} title={messages.output.recordingTab} />
              )}
              {session.status === 'connecting' && <Icon name="spinner" size={12} strokeWidth={3} className="spin tab__spinner" />}
            </button>
            <button
              type="button"
              className="tab__close"
              aria-label={messages.tabs.close(label)}
              onClick={() => onClose(session.id)}
            >
              <Icon name="close" size={12} strokeWidth={2.6} />
            </button>
          </div>
        );
      })}
    </div>
    <button type="button" className="button button--ghost button--icon tabbar__new" aria-label={messages.tabs.newConnection} onClick={onNew}>
      <Icon name="plus" size={15} strokeWidth={2.4} />
    </button>
    <div className="tabbar__spacer" />
    <button
      type="button"
      className={`button button--outline tabbar__split${isFilesOpen ? ' button--selected' : ''}`}
      aria-pressed={isFilesOpen}
      disabled={activeId === null}
      onClick={onToggleFiles}
    >
      <Icon name="folder" size={15} />
      {messages.tabs.files}
    </button>
    <button
      type="button"
      className={`button button--outline tabbar__split${broadcastReceivers ? ' tabbar__broadcast--on' : ''}`}
      aria-pressed={broadcastReceivers !== null}
      title={messages.broadcast.buttonHint(BROADCAST_SHORTCUT)}
      disabled={broadcastReceivers === null && sessions.length < 2}
      onClick={onToggleBroadcast}
    >
      <Icon name="broadcast" size={15} />
      {messages.broadcast.button}
    </button>
    <button
      type="button"
      className={`button button--outline tabbar__split${isSplitRequested ? ' button--selected' : ''}`}
      aria-pressed={isSplitRequested}
      disabled={sessions.length < 2}
      onClick={onToggleSplit}
    >
      <Icon name="split" size={15} />
      {messages.tabs.split}
    </button>
  </div>
  );
};
