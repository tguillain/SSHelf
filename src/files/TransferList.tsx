import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { formatSize } from './paths';
import { isFinished, type Transfer } from './useTransfers';

type TransferListProps = {
  transfers: Transfer[];
  onCancel: (transfer: Transfer) => void;
  onClearFinished: () => void;
};

const percentOf = (transfer: Transfer) =>
  transfer.total ? Math.min(100, Math.round((transfer.transferred / transfer.total) * 100)) : null;

export const TransferList = ({ transfers, onCancel, onClearFinished }: TransferListProps) => {
  const { messages } = useI18n();
  const text = messages.files;

  if (transfers.length === 0) {
    return null;
  }

  const statusText = (transfer: Transfer) => {
    switch (transfer.status) {
      case 'queued':
        return '…';
      case 'running': {
        const percent = percentOf(transfer);
        return percent === null ? formatSize(transfer.transferred) : `${percent}%`;
      }
      case 'done':
        return text.transferDone;
      case 'cancelled':
        return text.transferCancelled;
      case 'folder':
        return text.folderNotYet(transfer.name);
      case 'failed':
        return text.transferFailed(transfer.detail ?? '');
    }
  };

  return (
    <section className="transfers" aria-label={text.transfers}>
      <header className="transfers__header">
        <span>{text.transfers}</span>
        {transfers.some(isFinished) && (
          <button type="button" className="button button--ghost transfers__clear" onClick={onClearFinished}>
            {text.clearFinished}
          </button>
        )}
      </header>
      <ul className="transfers__list">
        {transfers.map((transfer) => {
          const percent = percentOf(transfer);
          const isProblem = transfer.status === 'failed' || transfer.status === 'folder';
          return (
            <li key={transfer.id} className={`transfers__item transfers__item--${transfer.status}`}>
              <div className="transfers__line">
                <Icon name={transfer.direction === 'upload' ? 'up' : 'download'} size={13} className="transfers__direction" />
                <span className="transfers__name">{transfer.name}</span>
                {!isFinished(transfer) && (
                  <button
                    type="button"
                    className="button button--ghost button--icon transfers__cancel"
                    aria-label={text.cancelTransfer(transfer.name)}
                    title={text.cancelTransfer(transfer.name)}
                    onClick={() => onCancel(transfer)}
                  >
                    <Icon name="close" size={12} strokeWidth={2.2} />
                  </button>
                )}
              </div>
              {transfer.status === 'running' && (
                <div className="transfers__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
                  <div className="transfers__fill" style={{ width: `${percent ?? 0}%` }} />
                </div>
              )}
              <div className={`transfers__status${isProblem ? ' transfers__status--problem' : ''}`}>
                <span>{statusText(transfer)}</span>
                {transfer.status === 'done' && transfer.direction === 'download' && (
                  <button
                    type="button"
                    className="transfers__reveal"
                    onClick={() =>
                      revealItemInDir(transfer.localPath).catch((error: unknown) => console.warn('Could not reveal', error))
                    }
                  >
                    {text.showInFolder}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
