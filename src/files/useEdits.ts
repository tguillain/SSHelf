import { useCallback, useState } from 'react';
import { sftpEditOpen, sftpEditResolve, sftpEditStop, type EditEvent } from '../backend';

export type EditStatus = 'opening' | 'watching' | 'saving' | 'saved' | 'conflict' | 'reloaded' | 'failed' | 'disconnected';

export type Edit = {
  id: string;
  name: string;
  remotePath: string;
  localPath: string | null;
  status: EditStatus;
  savedAt: number | null;
  detail: string | null;
};

export const hasUnsentChanges = (edit: Edit) => edit.status === 'conflict' || edit.status === 'failed';

const errorText = (error: unknown) => (typeof error === 'string' ? error : String(error));

export const useEdits = (sessionId: string | null) => {
  const [edits, setEdits] = useState<Edit[]>([]);

  const update = useCallback((id: string, changes: Partial<Edit>) => {
    setEdits((current) => current.map((edit) => (edit.id === id ? { ...edit, ...changes } : edit)));
  }, []);

  const remove = useCallback((id: string) => setEdits((current) => current.filter((edit) => edit.id !== id)), []);

  const handleEvent = useCallback(
    (id: string, event: EditEvent) => {
      switch (event.kind) {
        case 'saving':
          update(id, { status: 'saving', detail: null });
          break;
        case 'saved':
          update(id, { status: 'saved', savedAt: event.at, detail: null });
          break;
        case 'conflict':
          update(id, { status: 'conflict' });
          break;
        case 'reloaded':
          update(id, { status: 'reloaded', detail: null });
          break;
        case 'failed':
          update(id, { status: 'failed', detail: event.detail });
          break;
        case 'disconnected':
          update(id, { status: 'disconnected', localPath: event.localPath });
          break;
      }
    },
    [update],
  );

  const open = useCallback(
    async (name: string, remotePath: string, editor: string) => {
      if (!sessionId) {
        return;
      }
      const existing = edits.find((edit) => edit.remotePath === remotePath && edit.status !== 'disconnected');
      if (existing) {
        return;
      }
      const id = crypto.randomUUID();
      setEdits((current) => [
        ...current,
        { id, name, remotePath, localPath: null, status: 'opening', savedAt: null, detail: null },
      ]);
      try {
        const localPath = await sftpEditOpen(
          { sessionId, editId: id, remotePath, editor: editor.trim() || null },
          (event) => handleEvent(id, event),
        );
        update(id, { status: 'watching', localPath });
      } catch (error) {
        update(id, { status: 'failed', detail: errorText(error) });
      }
    },
    [edits, handleEvent, sessionId, update],
  );

  const resolve = useCallback(
    (edit: Edit, sendMine: boolean) => {
      update(edit.id, { status: sendMine ? 'saving' : 'watching' });
      sftpEditResolve(edit.id, sendMine).catch((error: unknown) => update(edit.id, { status: 'failed', detail: errorText(error) }));
    },
    [update],
  );

  const stop = useCallback(
    (edit: Edit) => {
      remove(edit.id);
      if (edit.status !== 'disconnected' && edit.localPath !== null) {
        sftpEditStop(edit.id).catch((error: unknown) => console.warn('Could not stop editing', error));
      }
    },
    [remove],
  );

  return { edits, open, resolve, stop };
};
