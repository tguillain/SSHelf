import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';

export type Notice = { id: string; message: string; isError?: boolean; onDismiss?: () => void };

export const Notices = ({ notices }: { notices: Notice[] }) => {
  const { messages } = useI18n();

  return (
    <div className="notices">
      {notices.map((notice) => (
        <div key={notice.id} className={`notice${notice.isError ? ' notice--error' : ''}`} role={notice.isError ? 'alert' : 'status'}>
          {notice.isError && <Icon name="warning" size={16} />}
          <span className="notice__text">{notice.message}</span>
          {notice.onDismiss && (
            <button type="button" className="icon-button" aria-label={messages.dialog.close} title={messages.dialog.close} onClick={notice.onDismiss}>
              <Icon name="close" size={12} strokeWidth={2.2} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
};
