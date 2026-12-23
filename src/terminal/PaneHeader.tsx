import { formatAddress } from '../connections/environments';
import type { Connection } from '../connections/types';
import { BroadcastStatus, type BroadcastInfo } from '../broadcast/BroadcastStatus';
import { useI18n } from '../i18n/useI18n';

type PaneHeaderProps = {
  connection: Connection;
  label: string;
  isSplit: boolean;
  isFocused: boolean;
  broadcast: BroadcastInfo | null;
  onFocus: () => void;
  onStopBroadcast: () => void;
};

export const PaneHeader = ({ connection, label, isSplit, isFocused, broadcast, onFocus, onStopBroadcast }: PaneHeaderProps) => {
  const { messages } = useI18n();
  const environment = messages.environments[connection.environment].name;

  if (!isSplit && !broadcast) {
    return null;
  }

  return (
    <div className="pane-head" onMouseDown={onFocus}>
      <div className="pane-head__lines">
        {isSplit && (
          <button type="button" className="pane-head__title" aria-current={isFocused} onClick={onFocus}>
            <span className="pane-head__name">{label}</span>
            <span className="pane-head__address">
              <span className={connection.environment === 'prod' ? 'pane-head__environment' : undefined}>{environment}</span>
              {' · '}
              {formatAddress(connection)}
            </span>
          </button>
        )}
        {broadcast && <BroadcastStatus info={broadcast} />}
      </div>
      {broadcast && (broadcast.isReceiving || !isSplit) && (
        <button type="button" className="button button--on-terminal" onClick={onStopBroadcast}>
          {messages.broadcast.stop}
        </button>
      )}
    </div>
  );
};
