import { useEffect, useState } from 'react';
import { ENVIRONMENT_COLORS, ENVIRONMENT_TINTS, formatAddress } from '../connections/environments';
import type { Connection } from '../connections/types';
import { useI18n } from '../i18n/useI18n';
import type { SessionStatus } from '../sessions/useSessions';
import type { TunnelDisplayStatus } from '../tunnels/useTunnels';
import { Icon } from '../ui/Icon';
import { modifierKey } from '../ui/platform';

type ConnectionRowProps = {
  connection: Connection;
  status: SessionStatus | null;
  tunnelStatus: TunnelDisplayStatus | null;
  jumpName: string | null;
  isActive: boolean;
  onOpen: () => void;
  onOpenNew: () => void;
  onDelete: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onToggleTunnels: () => void;
};

const CONFIRM_TIMEOUT_MS = 3000;

export const ConnectionRow = ({
  connection,
  status,
  tunnelStatus,
  jumpName,
  isActive,
  onOpen,
  onOpenNew,
  onDelete,
  onEdit,
  onDuplicate,
  onToggleTunnels,
}: ConnectionRowProps) => {
  const [isConfirmingDelete, setConfirmingDelete] = useState(false);
  const { messages } = useI18n();
  const color = ENVIRONMENT_COLORS[connection.environment];
  const address = formatAddress(connection);

  useEffect(() => {
    if (!isConfirmingDelete) {
      return;
    }
    const timer = window.setTimeout(() => setConfirmingDelete(false), CONFIRM_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [isConfirmingDelete]);

  const handleDelete = () => {
    if (isConfirmingDelete) {
      onDelete();
      return;
    }
    setConfirmingDelete(true);
  };

  return (
    <div className={`connection${isActive ? ' connection--active' : ''}`}>
      <button
        type="button"
        className="connection__open"
        onClick={(event) => (event.ctrlKey || event.metaKey ? onOpenNew() : onOpen())}
        onAuxClick={(event) => event.button === 1 && onOpenNew()}
        title={messages.connectionRow.connectTo(address, modifierKey)}
      >
        <span className="connection__icon" style={{ color, background: ENVIRONMENT_TINTS[connection.environment] }}>
          <Icon name="server" size={15} />
        </span>
        <span className="connection__text">
          <span className="connection__name">{connection.name}</span>
          <span className="connection__address">
            {address}
            {jumpName && <span className="connection__via"> {messages.connectionRow.via(jumpName)}</span>}
          </span>
        </span>
        {status && (
          <>
            <span className={`status-dot status-dot--${status}`} aria-hidden="true" />
            <span className="visually-hidden">{messages.connectionRow.states[status]}</span>
          </>
        )}
      </button>
      {!isConfirmingDelete && (connection.tunnels?.length ?? 0) > 0 && (
        <button
          type="button"
          className={`connection__action connection__tunnel${tunnelStatus ? ` connection__tunnel--${tunnelStatus === 'reconnecting' ? 'connecting' : tunnelStatus}` : ''}`}
          onClick={onToggleTunnels}
          aria-label={messages.connectionRow.tunnels(connection.name)}
          aria-pressed={tunnelStatus === 'on' || tunnelStatus === 'connecting' || tunnelStatus === 'reconnecting'}
          title={messages.connectionRow.tunnelStates[tunnelStatus ?? 'off']}
        >
          <Icon
            name={tunnelStatus === 'connecting' || tunnelStatus === 'reconnecting' ? 'spinner' : 'tunnel'}
            size={14}
            className={tunnelStatus === 'connecting' || tunnelStatus === 'reconnecting' ? 'spin' : undefined}
          />
        </button>
      )}
      {!isConfirmingDelete && (
        <>
          {status && (
            <button
              type="button"
              className="connection__action"
              onClick={onOpenNew}
              aria-label={messages.connectionRow.newSession(connection.name)}
              title={messages.connectionRow.newSessionTitle(modifierKey)}
            >
              <Icon name="plus" size={14} strokeWidth={2.4} />
            </button>
          )}
          <button
            type="button"
            className="connection__action"
            onClick={onEdit}
            aria-label={messages.connectionRow.edit(connection.name)}
            title={messages.connectionRow.editTitle}
          >
            <Icon name="edit" size={14} />
          </button>
          <button
            type="button"
            className="connection__action"
            onClick={onDuplicate}
            aria-label={messages.connectionRow.duplicate(connection.name)}
            title={messages.connectionRow.duplicateTitle}
          >
            <Icon name="copy" size={14} />
          </button>
        </>
      )}
      <button
        type="button"
        className={`connection__delete${isConfirmingDelete ? ' connection__delete--confirm' : ''}`}
        onClick={handleDelete}
        aria-label={
          isConfirmingDelete
            ? messages.connectionRow.confirmDelete(connection.name)
            : messages.connectionRow.delete(connection.name)
        }
        title={isConfirmingDelete ? messages.connectionRow.clickAgainToDelete : messages.connectionRow.deleteTitle}
      >
        {isConfirmingDelete ? messages.connectionRow.deleteQuestion : <Icon name="trash" size={14} />}
      </button>
    </div>
  );
};
