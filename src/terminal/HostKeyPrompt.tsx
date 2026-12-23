import { useContext, useId } from 'react';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { DelayedRequestContext } from '../ui/Overlay';

type HostKeyPromptProps = {
  host: string;
  algorithm: string;
  fingerprint: string;
  onAnswer: (accept: boolean) => void;
};

export const HostKeyPrompt = ({ host, algorithm, fingerprint, onAnswer }: HostKeyPromptProps) => {
  const { messages } = useI18n();
  const isDelayed = useContext(DelayedRequestContext);
  const id = useId();

  return (
  <div className="prompt" role="alertdialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`}>
    <Icon name="shield" size={36} strokeWidth={1.4} />
    <h3 id={`${id}-title`} className="prompt__title">
      {messages.hostKey.title(host)}
    </h3>
    <p id={`${id}-text`} className="prompt__text">
      {messages.hostKey.text}
    </p>
    <dl className="prompt__facts">
      <dt>{messages.hostKey.algorithm}</dt>
      <dd className="mono">{algorithm}</dd>
      <dt>{messages.hostKey.fingerprint}</dt>
      <dd className="mono prompt__fingerprint">{fingerprint}</dd>
    </dl>
    <div className="prompt__actions">
      <button type="button" className="button button--secondary" aria-disabled={isDelayed || undefined} onClick={() => onAnswer(false)}>
        {messages.hostKey.refuse}
      </button>
      <button type="button" className="button button--primary" data-answer-focus aria-disabled={isDelayed || undefined} onClick={() => onAnswer(true)}>
        {messages.hostKey.trust}
      </button>
    </div>
  </div>
  );
};
