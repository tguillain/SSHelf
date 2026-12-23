import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import type { UpdateState } from './useUpdater';

type UpdateButtonProps = {
  state: UpdateState;
  onInstall: () => void;
};

export const UpdateButton = ({ state, onInstall }: UpdateButtonProps) => {
  const { messages } = useI18n();

  if (state.phase === 'idle') {
    return null;
  }
  if (state.phase === 'installing') {
    const percent = state.progress === null ? null : Math.round(state.progress * 100);
    return (
      <span className="toolbar__group update">
        <Icon name="spinner" size={16} strokeWidth={2.4} className="spin" />
        {messages.update.installing(percent)}
      </span>
    );
  }
  if (state.phase === 'failed') {
    return (
      <button type="button" className="toolbar__group tool tool--text tool--failed" title={state.detail} onClick={onInstall}>
        <Icon name="warning" size={16} />
        {messages.update.failed}
      </button>
    );
  }
  return (
    <button type="button" className="toolbar__group tool tool--text update" title={messages.update.installHint} onClick={onInstall}>
      <Icon name="download" size={16} />
      {messages.update.available(state.version)}
    </button>
  );
};
