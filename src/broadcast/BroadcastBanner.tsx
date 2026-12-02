import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { isMac } from '../ui/platform';

export const BROADCAST_SHORTCUT = isMac ? '⌘⇧B' : 'Ctrl+Shift+B';

export type BroadcastInfo = {
  isReceiving: boolean;
  names: string[];
  productionNames: string[];
};

type BroadcastBannerProps = {
  info: BroadcastInfo;
  onStop: () => void;
};

export const BroadcastBanner = ({ info, onStop }: BroadcastBannerProps) => {
  const { messages } = useI18n();
  const text = messages.broadcast;
  const hasProduction = info.productionNames.length > 0;

  return (
    <div className={`broadcast-banner${hasProduction ? ' broadcast-banner--production' : ''}`} role="status">
      <Icon name={hasProduction ? 'warning' : 'broadcast'} size={14} />
      <span className="broadcast-banner__text">
        {info.isReceiving ? text.receiving(info.names.length, info.names.join(', ')) : text.notIncluded(info.names.length)}
        {hasProduction && <strong> {text.includesProduction(info.productionNames.join(', '))}</strong>}
      </span>
      <kbd className="broadcast-banner__key">{BROADCAST_SHORTCUT}</kbd>
      <button type="button" className="button button--ghost broadcast-banner__stop" onClick={onStop}>
        {text.stop}
      </button>
    </div>
  );
};
