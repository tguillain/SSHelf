import { useCallback, useRef, useState } from 'react';
import {
  sftpCancel,
  sftpDownload,
  sftpUpload,
  toTransferFailure,
  type TransferProgress,
  type TransferSummary,
} from '../backend';

export type TransferDirection = 'upload' | 'download';

export type TransferStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export type Transfer = {
  id: string;
  direction: TransferDirection;
  name: string;
  isFolder: boolean;
  transferred: number;
  total: number | null;
  filesDone: number;
  filesTotal: number;
  status: TransferStatus;
  detail: string | null;
  summary: TransferSummary | null;
};

export type UploadRequest = {
  name: string;
  localPath: string;
  remotePath: string;
  replace: boolean;
};

const FINISHED: TransferStatus[] = ['done', 'failed', 'cancelled'];

export const isFinished = (transfer: Transfer) => FINISHED.includes(transfer.status);

const newTransfer = (direction: TransferDirection, name: string, isFolder: boolean, status: TransferStatus): Transfer => ({
  id: crypto.randomUUID(),
  direction,
  name,
  isFolder,
  transferred: 0,
  total: null,
  filesDone: 0,
  filesTotal: 0,
  status,
  detail: null,
  summary: null,
});

export const useTransfers = (sessionId: string | null, onUploaded: () => void) => {
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const cancelledQueued = useRef(new Set<string>());
  const onUploadedRef = useRef(onUploaded);
  onUploadedRef.current = onUploaded;

  const update = useCallback((id: string, changes: Partial<Transfer>) => {
    setTransfers((current) => current.map((transfer) => (transfer.id === id ? { ...transfer, ...changes } : transfer)));
  }, []);

  const track = useCallback(
    (id: string) => (progress: TransferProgress) =>
      update(id, {
        transferred: progress.transferred,
        total: progress.total,
        filesDone: progress.filesDone,
        filesTotal: progress.filesTotal,
      }),
    [update],
  );

  const settle = useCallback(
    (id: string, error: unknown) => {
      const failure = toTransferFailure(error);
      if (failure.code === 'cancelled') {
        update(id, { status: 'cancelled' });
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
      const added = requests.map((request) => ({ request, transfer: newTransfer('upload', request.name, false, 'queued') }));
      setTransfers((current) => [...current, ...added.map(({ transfer }) => transfer)]);
      for (const { request, transfer } of added) {
        const id = transfer.id;
        queue.current = queue.current.then(async () => {
          if (cancelledQueued.current.delete(id)) {
            return;
          }
          update(id, { status: 'running' });
          try {
            const summary = await sftpUpload(
              { sessionId, transferId: id, localPath: request.localPath, remotePath: request.remotePath, replace: request.replace },
              track(id),
            );
            update(id, { status: 'done', summary });
            onUploadedRef.current();
          } catch (error) {
            settle(id, error);
          }
        });
      }
    },
    [sessionId, settle, track, update],
  );

  const download = useCallback(
    async (name: string, remotePath: string, localPath: string, isFolder: boolean) => {
      if (!sessionId) {
        return;
      }
      const transfer = newTransfer('download', name, isFolder, 'running');
      setTransfers((current) => [...current, transfer]);
      try {
        const summary = await sftpDownload({ sessionId, transferId: transfer.id, remotePath, localPath }, track(transfer.id));
        update(transfer.id, { status: 'done', summary });
      } catch (error) {
        settle(transfer.id, error);
      }
    },
    [sessionId, settle, track, update],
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
