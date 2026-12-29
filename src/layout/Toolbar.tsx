import type { ReactNode } from 'react';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { isMac, paletteShortcut, shortcutLabel } from '../ui/platform';
import { BROADCAST_SHORTCUT } from '../broadcast/BroadcastStatus';
import type { UpdateState } from '../updates/useUpdater';
import { UpdateButton } from '../updates/UpdateButton';
import { WindowControls } from './WindowControls';

export type SessionActions = {
  isFilesOpen: boolean;
  canShowFiles: boolean;
  onToggleFiles: () => void;
  isSplit: boolean;
  canSplit: boolean;
  onToggleSplit: () => void;
  isBroadcasting: boolean;
  canBroadcast: boolean;
  onToggleBroadcast: () => void;
};

type ToolbarProps = {
  title: ReactNode;
  isSidebarHidden: boolean;
  onShowSidebar: () => void;
  sessionActions: SessionActions | null;
  serverActions: { onEdit: () => void; onMore: (anchor: Element) => void } | null;
  tunnels: ReactNode;
  updateState: UpdateState;
  onInstallUpdate: () => void;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
};

export const Toolbar = ({
  title,
  isSidebarHidden,
  onShowSidebar,
  sessionActions,
  serverActions,
  tunnels,
  updateState,
  onInstallUpdate,
  onOpenPalette,
  onOpenSettings,
}: ToolbarProps) => {
  const { messages } = useI18n();
  const text = messages.toolbar;

  return (
    <header className="toolbar" data-tauri-drag-region>
      {isSidebarHidden && (
        <>
          {isMac && <span className="traffic-space" data-tauri-drag-region />}
          <div className="toolbar__group toolbar__reveal">
            <button type="button" className="tool" aria-label={messages.sidebar.show} title={messages.sidebar.show} onClick={onShowSidebar}>
              <Icon name="sidebar" size={18} />
            </button>
          </div>
        </>
      )}
      <div className="toolbar__title" data-tauri-drag-region="deep">
        {title}
      </div>
      {sessionActions && (
        <div className="toolbar__group">
          <button
            type="button"
            className="tool"
            aria-label={text.files}
            title={text.files}
            aria-pressed={sessionActions.isFilesOpen}
            disabled={!sessionActions.canShowFiles}
            onClick={sessionActions.onToggleFiles}
          >
            <Icon name="folder" size={18} />
          </button>
          <button
            type="button"
            className="tool"
            aria-label={text.split}
            title={text.split}
            aria-pressed={sessionActions.isSplit}
            disabled={!sessionActions.canSplit}
            onClick={sessionActions.onToggleSplit}
          >
            <Icon name="split" size={18} />
          </button>
          <button
            type="button"
            className="tool"
            aria-label={messages.broadcast.button}
            title={messages.broadcast.buttonHint(BROADCAST_SHORTCUT)}
            aria-pressed={sessionActions.isBroadcasting}
            disabled={!sessionActions.canBroadcast}
            onClick={sessionActions.onToggleBroadcast}
          >
            <Icon name="broadcast" size={18} />
          </button>
        </div>
      )}
      {serverActions && (
        <>
          <div className="toolbar__group">
            <button type="button" className="tool tool--text" aria-label={messages.dialog.editTitle} onClick={serverActions.onEdit}>
              {text.edit}
            </button>
          </div>
          <div className="toolbar__group">
            <button
              type="button"
              className="tool"
              aria-label={text.more}
              title={text.more}
              aria-haspopup="menu"
              onClick={(event) => serverActions.onMore(event.currentTarget)}
            >
              <Icon name="more" size={18} />
            </button>
          </div>
        </>
      )}
      {tunnels}
      <UpdateButton state={updateState} onInstall={onInstallUpdate} />
      <div className="toolbar__group">
        <button type="button" className="tool" aria-label={text.palette} title={messages.palette.open(paletteShortcut)} onClick={onOpenPalette}>
          <Icon name="palette" size={18} />
        </button>
        {!isMac && (
          <button type="button" className="tool" aria-label={messages.settings.title} title={messages.status.openSettings(shortcutLabel(','))} onClick={onOpenSettings}>
            <Icon name="settings" size={18} />
          </button>
        )}
      </div>
      {!isMac && <WindowControls />}
    </header>
  );
};
