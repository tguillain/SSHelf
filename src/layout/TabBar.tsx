import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { Connection } from '../connections/types';
import { useI18n } from '../i18n/useI18n';
import { sessionLabel } from '../sessions/sessionLabel';
import type { Session } from '../sessions/useSessions';
import { adjacentIndex } from '../ui/focus';
import { Icon } from '../ui/Icon';
import { isMac } from '../ui/platform';

type TabBarProps = {
  sessions: Session[];
  connectionsById: Map<string, Connection>;
  activeId: string | null;
  onSelect: (sessionId: string) => void;
  onClose: (sessionId: string) => void;
  onNew: () => void;
  broadcastReceivers: ReadonlySet<string> | null;
  onToggleBroadcastTab: (sessionId: string) => void;
  recordingIds: ReadonlySet<string>;
};

export const TabBar = ({
  sessions,
  connectionsById,
  activeId,
  onSelect,
  onClose,
  onNew,
  broadcastReceivers,
  onToggleBroadcastTab,
  recordingIds,
}: TabBarProps) => {
  const { messages } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.querySelector('.tab--active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  const handleArrows = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : null;
    const tabs = [...(listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
    const index = tabs.indexOf(event.target as HTMLElement);
    if (step !== null && index !== -1) {
      event.preventDefault();
      tabs[adjacentIndex(tabs.length, index, step)].focus();
    }
  };

  return (
    <div className="tabbar">
      <div className="tabbar__tabs" role="tablist" aria-label={messages.tabs.label} ref={listRef} onKeyDown={handleArrows}>
        {sessions.map((session) => {
          const connection = connectionsById.get(session.connectionId);
          if (!connection) {
            return null;
          }
          const isActive = session.id === activeId;
          const label = sessionLabel(connection, session);
          const isReceiving = broadcastReceivers?.has(session.id) ?? false;
          const close = (
            <button type="button" className="tab__close" aria-label={messages.tabs.close(label)} title={messages.tabs.close(label)} onClick={() => onClose(session.id)}>
              <Icon name="close" size={12} strokeWidth={2.2} />
            </button>
          );
          const broadcast = broadcastReceivers && (
            <button
              type="button"
              className="tab__broadcast"
              aria-pressed={isReceiving}
              aria-label={messages.broadcast.tabToggle(label, isReceiving)}
              title={messages.broadcast.tabToggle(label, isReceiving)}
              onClick={() => onToggleBroadcastTab(session.id)}
            >
              <span className="tab__check">{isReceiving && <Icon name="check" size={11} strokeWidth={3.4} />}</span>
            </button>
          );
          const hasCloseOnLeft = isMac && !broadcast;
          return (
            <div key={session.id} className={`tab${isActive ? ' tab--active' : ''}${broadcast ? ' tab--broadcast' : ''}`}>
              {broadcast || (hasCloseOnLeft ? close : <span className="tab__spacer" />)}
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                className="tab__select"
                title={connection.environment === 'prod' ? `${label} — ${messages.environments.prod.name}` : label}
                onClick={() => onSelect(session.id)}
                onAuxClick={(event) => event.button === 1 && onClose(session.id)}
              >
                <span className="tab__name">{label}</span>
                {connection.environment === 'prod' && <span className="tab__environment">&nbsp;— {messages.environments.prod.name}</span>}
                {recordingIds.has(session.id) && (
                  <span className="tab__recording" role="img" aria-label={messages.output.recordingTab} title={messages.output.recordingTab} />
                )}
                {session.status === 'connecting' && <Icon name="spinner" size={11} strokeWidth={2.6} className="spin tab__spinner" />}
              </button>
              {hasCloseOnLeft ? <span className="tab__spacer" /> : close}
            </div>
          );
        })}
      </div>
      <button type="button" className="tabbar__new" aria-label={messages.tabs.newTab} title={messages.tabs.newTab} onClick={onNew}>
        <Icon name="plus" size={16} />
      </button>
    </div>
  );
};
