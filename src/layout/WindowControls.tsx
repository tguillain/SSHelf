import { getCurrentWindow } from '@tauri-apps/api/window';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';

export const WindowControls = () => {
  const { messages } = useI18n();
  const text = messages.titleBar;

  return (
    <div className="window-controls">
      <button type="button" className="window-controls__button" aria-label={text.minimize} title={text.minimize} onClick={() => void getCurrentWindow().minimize()}>
        <Icon name="minimize" size={16} />
      </button>
      <button type="button" className="window-controls__button" aria-label={text.maximize} title={text.maximize} onClick={() => void getCurrentWindow().toggleMaximize()}>
        <Icon name="maximize" size={15} />
      </button>
      <button type="button" className="window-controls__button window-controls__button--close" aria-label={text.close} title={text.close} onClick={() => void getCurrentWindow().close()}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
};
