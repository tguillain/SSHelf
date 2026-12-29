import type { Connection } from '../connections/types';
import type { Messages } from '../i18n/types';
import type { TunnelDisplayStatus } from '../tunnels/useTunnels';
import type { MenuItem } from '../ui/Menu';
import { modifierKey } from '../ui/platform';

type ConnectionMenuContext = {
  connection: Connection;
  tunnelStatus: TunnelDisplayStatus | null;
  messages: Messages;
  onOpen: () => void;
  onOpenNew: () => void;
  onToggleTunnels: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
};

export const connectionMenu = (context: ConnectionMenuContext): MenuItem[] => {
  const text = context.messages.connectionRow;
  const isRunning = context.tunnelStatus !== null && context.tunnelStatus !== 'failed';
  const tunnelItems: MenuItem[] =
    (context.connection.tunnels?.length ?? 0) > 0
      ? [
          { kind: 'action', label: isRunning ? text.stopTunnels : text.startTunnels, onSelect: context.onToggleTunnels },
          { kind: 'separator' },
        ]
      : [];
  return [
    { kind: 'action', label: text.connect, onSelect: context.onOpen },
    { kind: 'action', label: text.newSession, hint: text.clickHint(modifierKey), onSelect: context.onOpenNew },
    { kind: 'separator' },
    ...tunnelItems,
    { kind: 'action', label: text.edit, onSelect: context.onEdit },
    { kind: 'action', label: text.duplicate, onSelect: context.onDuplicate },
    { kind: 'separator' },
    { kind: 'action', label: text.delete, onSelect: context.onDelete },
  ];
};
