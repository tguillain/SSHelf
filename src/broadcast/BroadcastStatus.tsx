import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { isMac } from '../ui/platform';

export const BROADCAST_SHORTCUT = isMac ? '⌘⇧B' : 'Ctrl+Shift+B';

export type BroadcastInfo = {
  isReceiving: boolean;
  names: string[];
  productionNames: string[];
};

export const BroadcastStatus = ({ info }: { info: BroadcastInfo }) => {
  const { messages } = useI18n();
  const text = messages.broadcast;
  const hasProduction = info.productionNames.length > 0;

  return (
    <div className="pane-head__status" role="status">
      <Icon name={hasProduction ? 'warning' : 'broadcast'} size={15} />
      <span>
        {info.isReceiving ? text.receiving(info.names.length, info.names.join(', ')) : text.notIncluded(info.names.length)}
        {hasProduction && <strong className="pane-head__production"> {text.includesProduction(info.productionNames.join(', '))}</strong>}
      </span>
    </div>
  );
};
