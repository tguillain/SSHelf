import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';

type EmptyStateProps = {
  onNew: () => void;
  onImport: () => void;
};

export const EmptyState = ({ onNew, onImport }: EmptyStateProps) => {
  const { messages } = useI18n();

  return (
    <div className="page page--centered">
      <div className="page__column">
        <Icon name="server" size={44} strokeWidth={1.4} />
        <h2 className="page__heading">{messages.empty.welcome}</h2>
        <p className="page__text">{messages.empty.welcomeHint}</p>
        <div className="page__actions">
          <button type="button" className="button button--secondary" onClick={onImport}>
            {messages.empty.importConfig}
          </button>
          <button type="button" className="button button--primary" onClick={onNew}>
            {messages.empty.addServer}
          </button>
        </div>
      </div>
    </div>
  );
};
