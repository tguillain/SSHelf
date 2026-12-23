import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { formatPercent, formatSize } from './paths';
import { isFinished, type Transfer } from './useTransfers';

type TransferListProps = {
  transfers: Transfer[];
  onCancel: (transfer: Transfer) => void;
  onClearFinished: () => void;
};

const percentOf = (transfer: Transfer) =>
  transfer.total ? Math.min(100, Math.round((transfer.transferred / transfer.total) * 100)) : null;

const isMultiFile = (transfer: Transfer) => transfer.isFolder || transfer.filesTotal > 1;

export const TransferList = ({ transfers, onCancel, onClearFinished }: TransferListProps) => {
  const { locale, messages } = useI18n();
  const text = messages.files;

  if (transfers.length === 0) {
    return null;
  }

  const statusText = (transfer: Transfer) => {
    const failedCount = transfer.summary?.failed.length ?? 0;
    switch (transfer.status) {
      case 'queued':
        return '…';
      case 'running': {
        const percent = percentOf(transfer);
        const amount = percent === null ? formatSize(transfer.transferred, locale) : formatPercent(percent, locale);
        return isMultiFile(transfer) ? `${amount} · ${text.filesProgress(transfer.filesDone, transfer.filesTotal)}` : amount;
      }
      case 'done':
        if (failedCount > 0) {
          return text.partial(failedCount, (transfer.summary?.files ?? 0) + failedCount);
        }
        return text.doneFiles(transfer.summary?.files ?? 1);
      case 'cancelled':
        return text.transferCancelled;
      case 'failed':
        return text.transferFailed(transfer.detail ?? '');
    }
  };

  return (
    <section className="transfers" aria-label={text.transfers}>
      <header className="transfers__header">
        <span>{text.transfers}</span>
        {transfers.some(isFinished) && (
          <button type="button" className="link-button" onClick={onClearFinished}>
            {text.clearFinished}
          </button>
        )}
      </header>
      <ul className="transfers__list">
        {transfers.map((transfer) => {
          const percent = percentOf(transfer);
          const failedFiles = transfer.summary?.failed ?? [];
          const skippedLinks = transfer.summary?.skippedLinks ?? 0;
          const isProblem = transfer.status === 'failed' || failedFiles.length > 0;
          const destination = transfer.summary?.destination ?? null;
          // The progress of a single file fits on its own line.
          const isShortStatus = transfer.status === 'running' && !isMultiFile(transfer);
          return (
            <li key={transfer.id} className={`transfers__item transfers__item--${isProblem ? 'problem' : transfer.status}`}>
              <div className="transfers__line">
                <Icon name={transfer.direction === 'upload' ? 'up' : 'download'} size={16} className="transfers__direction" />
                {isMultiFile(transfer) && <Icon name="folder" size={13} className="transfers__direction" />}
                <span className="transfers__name">{transfer.name}</span>
                {isShortStatus && <span className="transfers__status">{statusText(transfer)}</span>}
                {!isFinished(transfer) && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={text.cancelTransfer(transfer.name)}
                    title={text.cancelTransfer(transfer.name)}
                    onClick={() => onCancel(transfer)}
                  >
                    <Icon name="close" size={12} strokeWidth={2.2} />
                  </button>
                )}
              </div>
              {transfer.status === 'running' && (
                <div
                  className="transfers__bar"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent ?? undefined}
                >
                  <div className="transfers__fill" style={{ width: `${percent ?? 0}%` }} />
                </div>
              )}
              {!isShortStatus && <div className={`transfers__status${isProblem ? ' transfers__status--problem' : ''}`}>
                <span>{statusText(transfer)}</span>
                {transfer.status === 'done' && transfer.direction === 'download' && destination && (
                  <button
                    type="button"
                    className="transfers__reveal"
                    onClick={() =>
                      revealItemInDir(destination).catch((error: unknown) => console.warn('Could not reveal', error))
                    }
                  >
                    {text.showInFolder}
                  </button>
                )}
              </div>}
              {skippedLinks > 0 && <div className="transfers__note">{text.skippedLinks(skippedLinks)}</div>}
              {failedFiles.length > 0 && (
                <details className="transfers__failures">
                  <summary>{text.failedFiles}</summary>
                  <ul>
                    {failedFiles.map((file) => (
                      <li key={file.path}>
                        <span className="mono">{file.path}</span>: {file.detail}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};
