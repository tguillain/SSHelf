import type { KeyboardEvent } from 'react';
import type { Connection } from '../connections/types';
import { useI18n } from '../i18n/useI18n';
import type { SessionStatus } from '../sessions/useSessions';
import type { TunnelDisplayStatus } from '../tunnels/useTunnels';
import { Icon } from '../ui/Icon';
import type { MenuAnchor } from '../ui/Menu';
import { modifierKey } from '../ui/platform';

type ConnectionRowProps = {
  connection: Connection;
  status: SessionStatus | null;
  tunnelStatus: TunnelDisplayStatus | null;
  jumpName: string | null;
  isSelected: boolean;
  hasMenu: boolean;
  onOpen: () => void;
  onOpenNew: () => void;
  onMenu: (anchor: MenuAnchor) => void;
};

// Where the menu opens when it is not opened with the pointer: over the right half of the row.
const anchorInRow = (row: Element): MenuAnchor => {
  const rect = row.getBoundingClientRect();
  return { x: rect.left + 132, y: rect.top + 16 };
};

export const ConnectionRow = ({
  connection,
  status,
  tunnelStatus,
  jumpName,
  isSelected,
  hasMenu,
  onOpen,
  onOpenNew,
  onMenu,
}: ConnectionRowProps) => {
  const { messages } = useI18n();
  const text = messages.connectionRow;
  const isOpen = status === 'connected' || status === 'connecting';
  const isStarting = tunnelStatus === 'connecting' || tunnelStatus === 'reconnecting';
  const address = `${connection.user}@${connection.host}${connection.port === 22 ? '' : `:${connection.port}`}`;
  const description = [
    connection.name,
    status ? text.states[status] : null,
    tunnelStatus ? text.tunnelStates[tunnelStatus] : null,
  ]
    .filter(Boolean)
    .join(', ');
  const tooltip = [text.connectTo(address, modifierKey), jumpName ? text.via(jumpName) : null].filter(Boolean).join(' · ');

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10') || event.key === 'ArrowRight') {
      event.preventDefault();
      onMenu(anchorInRow(event.currentTarget));
    }
  };

  return (
    <div data-environment={connection.environment} className={`server${isSelected ? ' server--selected' : ''}${hasMenu ? ' server--menu' : ''}`}>
      <button
        type="button"
        className="server__open"
        aria-label={description}
        aria-current={isSelected || undefined}
        title={tooltip}
        onClick={(event) => (event.ctrlKey || event.metaKey ? onOpenNew() : onOpen())}
        onAuxClick={(event) => event.button === 1 && onOpenNew()}
        onKeyDown={handleKeyDown}
        onContextMenu={(event) => {
          event.preventDefault();
          const isFromKeyboard = event.clientX === 0 && event.clientY === 0;
          onMenu(isFromKeyboard ? anchorInRow(event.currentTarget) : { x: event.clientX, y: event.clientY });
        }}
      >
        <Icon name={isOpen ? 'terminal' : 'server'} size={18} className={`server__icon${isOpen ? ' server__icon--open' : ''}`} />
        <span className="server__name">{connection.name}</span>
        {status === 'closed' && (
          <span className="server__closed" title={text.states.closed}>
            <Icon name="disconnected" size={16} />
          </span>
        )}
        {tunnelStatus && (
          <Icon
            name={isStarting ? 'spinner' : tunnelStatus === 'failed' ? 'warning' : 'tunnel'}
            size={16}
            className={`server__tunnel${isStarting ? ' spin' : ''}${tunnelStatus === 'failed' ? ' server__tunnel--failed' : ''}`}
          />
        )}
      </button>
      <button
        type="button"
        className="server__more"
        aria-label={text.actions(connection.name)}
        title={text.actions(connection.name)}
        aria-haspopup="menu"
        onClick={(event) => onMenu(anchorInRow(event.currentTarget.parentElement ?? event.currentTarget))}
      >
        <Icon name="more" size={16} />
      </button>
    </div>
  );
};
