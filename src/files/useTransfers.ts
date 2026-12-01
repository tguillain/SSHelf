import { useCallback, useRef, useState } from 'react';
import { sftpCancel, sftpDownload, sftpUpload, toTransferFailure } from '../backend';

export type TransferDirection = 'upload' | 'download';

export type TransferStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'folder';

export type Transfer = {
  id: string;
  direction: TransferDirection;
  name: string;
  localPath: string;
  transferred: number;
  total: number | null;
  status: TransferStatus;
  detail: string | null;
};

export type UploadRequest = {
  name: string;
  localPath: string;
  remotePath: string;
  replace: boolean;
};

const FINISHED: TransferStatus[] = ['done', 'failed', 'cancelled', 'folder'];

export const isFinished = (transfer: Transfer) => FINISHED.includes(transfer.status);

export const useTransfers = (sessionId: string | null, onUploaded: () => void) => {
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const cancelledQueued = useRef(new Set<string>());
  const onUploadedRef = useRef(onUploaded);
  onUploadedRef.current = onUploaded;

  const update = useCallback((id: string, changes: Partial<Transfer>) => {
    setTransfers((current) => current.map((transfer) => (transfer.id === id ? { ...transfer, ...changes } : transfer)));
  }, []);

  const settle = useCallback(
    (id: string, error: unknown) => {
      const failure = toTransferFailure(error);
      if (failure.code === 'cancelled') {
        update(id, { status: 'cancelled' });
      } else if (failure.code === 'folder') {
        update(id, { status: 'folder' });
      } else {
        update(id, { status: 'failed', detail: failure.detail });
      }
    },
    [update],
  );

  const upload = useCallback(
    (requests: UploadRequest[]) => {
      if (!sessionId || requests.length === 0) {
        return;
      }
      const added = requests.map((request) => ({ request, id: crypto.randomUUID() }));
      setTransfers((current) => [
        ...current,
        ...added.map(({ request, id }) => ({
          id,
          direction: 'upload' as const,
          name: request.name,
          localPath: request.localPath,
          transferred: 0,
          total: null,
          status: 'queued' as const,
          detail: null,
        })),
      ]);
      for (const { request, id } of added) {
        queue.current = queue.current.then(async () => {
          if (cancelledQueued.current.delete(id)) {
            return;
          }
          update(id, { status: 'running' });
          try {
            await sftpUpload(
              { sessionId, transferId: id, localPath: request.localPath, remotePath: request.remotePath, replace: request.replace },
              (transferred, total) => update(id, { transferred, total }),
            );
            update(id, { status: 'done' });
            onUploadedRef.current();
          } catch (error) {
            settle(id, error);
          }
        });
      }
    },
    [sessionId, settle, update],
  );

  const download = useCallback(
    async (name: string, remotePath: string, localPath: string) => {
      if (!sessionId) {
        return;
      }
      const id = crypto.randomUUID();
      setTransfers((current) => [
        ...current,
        { id, direction: 'download', name, localPath, transferred: 0, total: null, status: 'running', detail: null },
      ]);
      try {
        await sftpDownload({ sessionId, transferId: id, remotePath, localPath }, (transferred, total) =>
          update(id, { transferred, total }),
        );
        update(id, { status: 'done' });
      } catch (error) {
        settle(id, error);
      }
    },
    [sessionId, settle, update],
  );

  const cancel = useCallback(
    (transfer: Transfer) => {
      if (transfer.status === 'queued') {
        cancelledQueued.current.add(transfer.id);
        update(transfer.id, { status: 'cancelled' });
        return;
      }
      sftpCancel(transfer.id).catch((error: unknown) => console.warn('Could not cancel the transfer', error));
    },
    [update],
  );

  const clearFinished = useCallback(() => setTransfers((current) => current.filter((transfer) => !isFinished(transfer))), []);

  return { transfers, upload, download, cancel, clearFinished };
};
