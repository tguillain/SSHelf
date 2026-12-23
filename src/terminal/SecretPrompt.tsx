import { useContext, useId, useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { DelayedRequestContext } from '../ui/Overlay';
import type { SecretKind } from './sshSession';

type SecretPromptProps = {
  secretKind: SecretKind;
  message: string;
  onSubmit: (secret: string, remember: boolean) => void;
  onCancel: () => void;
};

export const SecretPrompt = ({ secretKind, message, onSubmit, onCancel }: SecretPromptProps) => {
  const { messages } = useI18n();
  const isDelayed = useContext(DelayedRequestContext);
  const formId = useId();
  const [secret, setSecret] = useState('');
  const [remember, setRemember] = useState(true);
  const label = secretKind === 'password' ? messages.secret.password : messages.secret.passphrase;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (secret) {
      onSubmit(secret, remember);
    }
  };

  return (
    <form
      className="prompt"
      aria-labelledby={`${formId}-title`}
      onSubmit={handleSubmit}
    >
      <Icon name="key" size={32} strokeWidth={1.4} />
      <h3 id={`${formId}-title`} className="prompt__title">
        {message}
      </h3>
      <div className="field">
        <label htmlFor={`${formId}-secret`} className="field__label">
          {label}
        </label>
        <input
          id={`${formId}-secret`}
          className="input"
          type="password"
          autoComplete="off"
          data-answer-focus
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
        />
      </div>
      <label className="checkbox">
        <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
        {messages.secret.remember}
      </label>
      <div className="prompt__actions">
        <button type="button" className="button button--secondary" aria-disabled={isDelayed || undefined} onClick={onCancel}>
          {messages.secret.cancel}
        </button>
        <button type="submit" className="button button--primary" disabled={!secret} aria-disabled={isDelayed || undefined}>
          {messages.secret.connect}
        </button>
      </div>
    </form>
  );
};
