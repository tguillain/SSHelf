import { getCurrentWindow } from '@tauri-apps/api/window';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { isMac } from '../ui/platform';

type TitleBarProps = {
  subtitle: string;
};

export const TitleBar = ({ subtitle }: TitleBarProps) => {
  const { messages } = useI18n();
  const appWindow = {
    minimize: () => getCurrentWindow().minimize(),
    toggleMaximize: () => getCurrentWindow().toggleMaximize(),
    close: () => getCurrentWindow().close(),
  };

  return (
    <header className={`titlebar${isMac ? ' titlebar--mac' : ''}`} data-tauri-drag-region>
      {!isMac && (
        <div className="titlebar__brand" data-tauri-drag-region>
          <span className="logo">
            <Icon name="terminal" size={14} strokeWidth={2.8} />
          </span>
          <span className="titlebar__name" data-tauri-drag-region>
            SSHelf
          </span>
        </div>
      )}
      <span className="titlebar__subtitle" data-tauri-drag-region>
        {subtitle}
      </span>
      <div className="titlebar__drag" data-tauri-drag-region />
      {!isMac && (
        <div className="titlebar__controls">
          <button type="button" className="titlebar__control" aria-label={messages.titleBar.minimize} onClick={() => appWindow.minimize()}>
            <Icon name="minimize" size={14} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className="titlebar__control"
            aria-label={messages.titleBar.maximize}
            onClick={() => appWindow.toggleMaximize()}
          >
            <Icon name="maximize" size={13} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className="titlebar__control titlebar__control--close"
            aria-label={messages.titleBar.close}
            onClick={() => appWindow.close()}
          >
            <Icon name="close" size={14} strokeWidth={1.5} />
          </button>
        </div>
      )}
    </header>
  );
};
