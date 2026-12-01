import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { shortcutLabel } from '../ui/platform';
import type { Snippet } from './types';

type SnippetsSectionProps = {
  snippets: Snippet[];
  startWithNew: boolean;
  onSave: (snippet: Snippet) => void;
  onRemove: (snippetId: string) => void;
};

const newDraft = (): Snippet => ({ id: crypto.randomUUID(), name: '', command: '' });

export const SnippetsSection = ({ snippets, startWithNew, onSave, onRemove }: SnippetsSectionProps) => {
  const { messages } = useI18n();
  const text = messages.settings.snippets;
  const [draft, setDraft] = useState<Snippet | null>(() => (startWithNew ? newDraft() : null));
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (startWithNew) {
      sectionRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [startWithNew]);

  const canSave = draft !== null && draft.name.trim() !== '' && draft.command.trim() !== '';

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (draft && canSave) {
      onSave(draft);
      setDraft(null);
    }
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setDraft(null);
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      handleSubmit(event);
    }
  };

  const editor = draft && (
    <form className="snippets__editor" onSubmit={handleSubmit} onKeyDown={handleKeyDown}>
      <label className="field__label" htmlFor="snippet-name">
        {text.name}
      </label>
      <input
        id="snippet-name"
        className="input"
        autoFocus
        placeholder={text.namePlaceholder}
        value={draft.name}
        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
      />
      <label className="field__label" htmlFor="snippet-command">
        {text.command}
      </label>
      <textarea
        id="snippet-command"
        className="input mono snippets__command"
        rows={3}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder="tail -f /var/log/nginx/error.log"
        aria-describedby="snippet-command-help"
        value={draft.command}
        onChange={(event) => setDraft({ ...draft, command: event.target.value })}
      />
      <p id="snippet-command-help" className="field__help">
        {text.commandHelp(shortcutLabel('↵'))}
      </p>
      <div className="snippets__actions">
        <button type="button" className="button button--ghost" onClick={() => setDraft(null)}>
          {text.cancel}
        </button>
        <button type="submit" className="button button--primary" disabled={!canSave}>
          {text.save}
        </button>
      </div>
    </form>
  );

  const isNewDraft = draft !== null && !snippets.some((snippet) => snippet.id === draft.id);

  return (
    <section className="settings__section" aria-labelledby="settings-snippets" ref={sectionRef}>
      <h3 id="settings-snippets" className="settings__heading">
        {text.title}
      </h3>
      <p className="field__help">{text.help(shortcutLabel('↵'))}</p>
      {snippets.length > 0 && (
        <ul className="snippets" aria-label={text.title}>
          {snippets.map((snippet) =>
            draft?.id === snippet.id ? (
              <li key={snippet.id}>{editor}</li>
            ) : (
              <li key={snippet.id} className="snippets__row">
                <span className="snippets__name">{snippet.name}</span>
                <span className="mono snippets__preview">{snippet.command.split('\n')[0]}</span>
                <button
                  type="button"
                  className="button button--ghost button--icon"
                  aria-label={text.edit(snippet.name)}
                  onClick={() => setDraft(snippet)}
                >
                  <Icon name="edit" size={13} />
                </button>
                <button
                  type="button"
                  className="button button--ghost button--icon"
                  aria-label={text.remove(snippet.name)}
                  onClick={() => onRemove(snippet.id)}
                >
                  <Icon name="trash" size={13} />
                </button>
              </li>
            ),
          )}
        </ul>
      )}
      {isNewDraft ? (
        editor
      ) : (
        <div className="snippets__footer">
          <button type="button" className="button button--ghost" onClick={() => setDraft(newDraft())}>
            <Icon name="plus" size={14} strokeWidth={2.4} />
            {text.add}
          </button>
        </div>
      )}
    </section>
  );
};
