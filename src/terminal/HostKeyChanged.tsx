import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';

export type ChangedHostKey = {
  host: string;
  fingerprint: string;
  line: number | null;
};

type HostKeyChangedProps = {
  change: ChangedHostKey;
  isFocused: boolean;
  onRetry: () => void;
  onCloseTab: () => void;
};

const COPIED_MS = 1500;

// There is deliberately no way to accept the new key from here: the old entry
// has to be removed from known_hosts by hand, after checking with whoever runs the server.
export const HostKeyChanged = ({ change, isFocused, onRetry, onCloseTab }: HostKeyChangedProps) => {
  const { messages } = useI18n();
  const text = messages.hostKeyChanged;
  const [isCopied, setCopied] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isFocused) {
      closeRef.current?.focus({ preventScroll: true });
    }
  }, [isFocused]);

  useEffect(() => {
    if (!isCopied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [isCopied]);

  const copy = () => {
    writeText(change.fingerprint)
      .then(() => setCopied(true))
      .catch((error: unknown) => console.warn('Clipboard write failed', error));
  };

  return (
    <div className="page page--centered blocked" role="alertdialog" aria-labelledby="blocked-title" aria-describedby="blocked-text">
      <div className="page__column">
        <Icon name="shield" size={44} strokeWidth={1.4} className="page__shield" />
        <div className="page__intro">
          <h2 id="blocked-title" className="page__heading">
            {text.title(change.host)}
          </h2>
          <p id="blocked-text" className="page__text">
            {text.text}
          </p>
        </div>
        <dl className="card card--on-terminal">
          <div className="card__row">
            <dt className="blocked__label">{text.received}</dt>
            <dd className="blocked__value mono">{change.fingerprint}</dd>
            <button type="button" className="icon-button" aria-label={isCopied ? messages.tunnels.copied : text.copy} title={isCopied ? messages.tunnels.copied : text.copy} onClick={copy}>
              <Icon name={isCopied ? 'check' : 'copy'} size={16} />
            </button>
          </div>
          <div className="card__row">
            <dt className="blocked__label">{text.known}</dt>
            <dd className="blocked__value mono">{text.knownEntry(change.line)}</dd>
          </div>
        </dl>
        <div className="page__actions">
          <button type="button" className="button button--secondary" onClick={onRetry}>
            {text.retry}
          </button>
          <button ref={closeRef} type="button" className="button button--primary" onClick={onCloseTab}>
            {text.closeTab}
          </button>
        </div>
      </div>
    </div>
  );
};
