import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { useEffect, useRef, useState } from 'react';
import type { Connection } from '../connections/types';
import { formatBackendMessage } from '../i18n/backendMessage';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { listenSide } from '../connections/tunnelSide';
import { describeForward } from './describeForward';
import { MAX_RECONNECT_ATTEMPTS, type TunnelRun } from './useTunnels';

type TunnelsBadgeProps = {
  runs: Record<string, TunnelRun>;
  connectionsById: Map<string, Connection>;
  onStop: (connectionId: string) => void;
  onRetry: (connection: Connection) => void;
};

const COPIED_MS = 1500;

export const TunnelsBadge = ({ runs, connectionsById, onStop, onRetry }: TunnelsBadgeProps) => {
  const { messages } = useI18n();
  const [isOpen, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const entries = Object.entries(runs);
  const openCount = entries.reduce(
    (total, [, run]) => total + (run.status === 'on' ? run.forwards.filter((forward) => forward.error === null).length : 0),
    0,
  );
  const hasFailure = entries.some(
    ([, run]) => run.status === 'failed' || run.forwards.some((forward) => forward.error !== null),
  );
  const isReconnecting = !hasFailure && entries.some(([, run]) => run.reconnectAttempt !== null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handlePointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', handlePointer);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointer);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(null), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (entries.length === 0) {
    return null;
  }

  const copy = (address: string) => {
    writeText(address)
      .then(() => setCopied(address))
      .catch((error: unknown) => console.warn('Clipboard write failed', error));
  };

  return (
    <div className="tunnels-badge" ref={rootRef}>
      <button
        type="button"
        className={`tunnels-badge__button${hasFailure ? ' tunnels-badge__button--failed' : ''}${isReconnecting ? ' tunnels-badge__button--reconnecting' : ''}`}
        aria-expanded={isOpen}
        onClick={() => setOpen((open) => !open)}
      >
        <Icon
          name={hasFailure ? 'warning' : isReconnecting ? 'spinner' : 'tunnel'}
          size={13}
          className={isReconnecting ? 'spin' : undefined}
        />
        {isReconnecting && openCount === 0 ? messages.tunnels.reconnecting : messages.tunnels.count(openCount)}
      </button>
      {isOpen && (
        <div className="tunnels-badge__panel" role="dialog" aria-label={messages.tunnels.listTitle}>
          {entries.map(([connectionId, run]) => {
            const connection = connectionsById.get(connectionId);
            if (!connection) {
              return null;
            }
            const tunnelsById = new Map((connection.tunnels ?? []).map((tunnel) => [tunnel.id, tunnel]));
            return (
              <section key={connectionId} className="tunnels-badge__group">
                <header className="tunnels-badge__header">
                  <span className="tunnels-badge__name">{connection.name}</span>
                  {run.status === 'failed' ? (
                    <button type="button" className="button button--ghost tunnels-badge__action" onClick={() => onRetry(connection)}>
                      {messages.tunnels.retryLabel}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="button button--ghost tunnels-badge__action"
                      aria-label={messages.tunnels.stop(connection.name)}
                      onClick={() => onStop(connectionId)}
                    >
                      {messages.tunnels.stopLabel}
                    </button>
                  )}
                </header>
                {run.reconnectAttempt !== null && run.status === 'connecting' && (
                  <p className="tunnels-badge__note">
                    {messages.tunnels.reconnectAttempt(run.reconnectAttempt, MAX_RECONNECT_ATTEMPTS)}
                  </p>
                )}
                {run.error && (
                  <p className={run.status === 'failed' ? 'tunnels-badge__error' : 'tunnels-badge__note'}>
                    {formatBackendMessage(messages.backend, run.error)}
                  </p>
                )}
                {run.forwards.map((forward) => {
                  const tunnel = tunnelsById.get(forward.tunnelId);
                  const kind = tunnel?.kind ?? 'local';
                  if (forward.error !== null) {
                    return (
                      <p key={forward.tunnelId} className="tunnels-badge__error">
                        {messages.tunnels.portFailed(
                          forward.port,
                          listenSide(kind),
                          formatBackendMessage(messages.backend, forward.error),
                        )}
                      </p>
                    );
                  }
                  const row = describeForward(kind, forward.port, tunnel, messages.tunnels);
                  return (
                    <div key={forward.tunnelId} className="tunnels-badge__row">
                      <span className="mono tunnels-badge__address">{row.address}</span>
                      {kind === 'socks' ? (
                        <span className="tunnels-badge__target">
                          <span className="tunnels-badge__tag">SOCKS5</span>
                        </span>
                      ) : (
                        <span className="tunnels-badge__target">{row.target}</span>
                      )}
                      <button
                        type="button"
                        className="button button--ghost button--icon tunnels-badge__copy"
                        aria-label={messages.tunnels.copyAddress(row.copy)}
                        title={copied === row.copy ? messages.tunnels.copied : messages.tunnels.copyAddress(row.copy)}
                        onClick={() => copy(row.copy)}
                      >
                        <Icon name={copied === row.copy ? 'check' : 'copy'} size={13} />
                      </button>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
