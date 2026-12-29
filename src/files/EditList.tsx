import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useState } from 'react';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { hasUnsentChanges, type Edit } from './useEdits';

type EditListProps = {
  edits: Edit[];
  onResolve: (edit: Edit, sendMine: boolean) => void;
  onStop: (edit: Edit) => void;
};

const timeOf = (millis: number, locale: string) =>
  new Date(millis).toLocaleTimeString(locale === 'fr' ? 'fr-FR' : 'en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const EditList = ({ edits, onResolve, onStop }: EditListProps) => {
  const { locale, messages } = useI18n();
  const text = messages.files;
  const [confirmingStop, setConfirmingStop] = useState<string | null>(null);

  if (edits.length === 0) {
    return null;
  }

  const statusText = (edit: Edit) => {
    switch (edit.status) {
      case 'opening':
        return text.editOpening;
      case 'watching':
        return text.editWatching;
      case 'saving':
        return text.editSaving;
      case 'saved':
        return edit.savedAt ? text.editSaved(timeOf(edit.savedAt, locale)) : text.editWatching;
      case 'conflict':
        return text.editConflict;
      case 'reloaded':
        return text.editReloaded;
      case 'failed':
        return text.editFailed(edit.detail ?? '');
      case 'disconnected':
        return text.editDisconnected;
    }
  };

  const requestStop = (edit: Edit) => {
    if (hasUnsentChanges(edit)) {
      setConfirmingStop(edit.id);
      return;
    }
    onStop(edit);
  };

  return (
    <section className="edits" aria-label={text.editing}>
      <header className="transfers__header">
        <span>{text.editing}</span>
      </header>
      <ul className="transfers__list">
        {edits.map((edit) => (
          <li key={edit.id} className={`edits__item edits__item--${edit.status}`}>
            <div className="transfers__line">
              <Icon name="edit" size={13} className="transfers__direction" />
              <span className="transfers__name" title={edit.remotePath}>
                {edit.name}
              </span>
              <button
                type="button"
                className="icon-button"
                aria-label={text.stopEditing(edit.name)}
                title={text.stopEditing(edit.name)}
                onClick={() => requestStop(edit)}
              >
                <Icon name="close" size={12} strokeWidth={2.2} />
              </button>
            </div>
            <div className="edits__status" role="status">
              {statusText(edit)}
            </div>
            {edit.status === 'conflict' && (
              <div className="files__actions edits__actions">
                <button type="button" className="button button--secondary button--small" onClick={() => onResolve(edit, true)}>
                  {text.sendMine}
                </button>
                <button type="button" className="button button--secondary button--small" onClick={() => onResolve(edit, false)}>
                  {text.keepServer}
                </button>
              </div>
            )}
            {edit.status === 'disconnected' && edit.localPath && (
              <div className="files__actions edits__actions">
                <button
                  type="button"
                  className="button button--secondary button--small"
                  onClick={() => revealItemInDir(edit.localPath ?? '').catch((error: unknown) => console.warn('Could not reveal', error))}
                >
                  {text.showCopy}
                </button>
              </div>
            )}
            {confirmingStop === edit.id && (
              <div className="files__confirm" role="alertdialog" aria-label={text.stopEditing(edit.name)}>
                <p>{text.stopUnsent(edit.name)}</p>
                <div className="files__actions">
                  <button
                    type="button"
                    className="button button--danger button--small"
                    onClick={() => {
                      setConfirmingStop(null);
                      onStop(edit);
                    }}
                  >
                    {text.stopAnyway}
                  </button>
                  <button type="button" className="button button--secondary button--small" autoFocus onClick={() => setConfirmingStop(null)}>
                    {text.keepEditing}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};
