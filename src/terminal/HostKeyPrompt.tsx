import { useContext, useId } from 'react';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { DelayedRequestContext } from '../ui/Overlay';

type HostKeyPromptProps = {
  host: string;
  algorithm: string;
  fingerprint: string;
  /** `null` for a server never seen. */
  knownAlgorithms: string[] | null;
  onAnswer: (accept: boolean) => void;
};

export const HostKeyPrompt = ({ host, algorithm, fingerprint, knownAlgorithms, onAnswer }: HostKeyPromptProps) => {
  const { messages } = useI18n();
  const isDelayed = useContext(DelayedRequestContext);
  const id = useId();
  // Return must not accept a key that may be someone else's.
  const isOtherKey = knownAlgorithms !== null;

  const answer = (accept: boolean) => {
    const isDefault = accept !== isOtherKey;
    return (
      <button
        key={String(accept)}
        type="button"
        className={`button button--${isDefault ? 'primary' : 'secondary'}`}
        data-answer-focus={isDefault || undefined}
        aria-disabled={isDelayed || undefined}
        onClick={() => onAnswer(accept)}
      >
        {accept ? messages.hostKey.trust : messages.hostKey.refuse}
      </button>
    );
  };
  // The default answer is on the right, as on macOS.
  const refuse = answer(false);
  const trust = answer(true);

  return (
  <div className="prompt" role="alertdialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`}>
    <Icon name="shield" size={36} strokeWidth={1.4} />
    <h3 id={`${id}-title`} className="prompt__title">
      {isOtherKey ? messages.hostKey.otherKeyTitle(host) : messages.hostKey.title(host)}
    </h3>
    <p id={`${id}-text`} className="prompt__text">
      {isOtherKey ? messages.hostKey.otherKeyText : messages.hostKey.text}
    </p>
    <dl className="prompt__facts">
      {knownAlgorithms && knownAlgorithms.length > 0 && (
        <>
          <dt>{messages.hostKey.knownKey}</dt>
          <dd className="mono">{knownAlgorithms.join(', ')}</dd>
        </>
      )}
      <dt>{isOtherKey ? messages.hostKey.receivedKey : messages.hostKey.algorithm}</dt>
      <dd className="mono">{algorithm}</dd>
      <dt>{messages.hostKey.fingerprint}</dt>
      <dd className="mono prompt__fingerprint">{fingerprint}</dd>
    </dl>
    <div className="prompt__actions">
      {isOtherKey ? [trust, refuse] : [refuse, trust]}
    </div>
  </div>
  );
};
