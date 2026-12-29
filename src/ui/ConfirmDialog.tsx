import { Overlay } from './Overlay';

type ConfirmDialogProps = {
  title: string;
  text: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export const ConfirmDialog = ({ title, text, confirmLabel, cancelLabel, onConfirm, onCancel }: ConfirmDialogProps) => (
  <Overlay onDismiss={onCancel}>
    <div
      className="prompt"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-text"
    >
      <h3 id="confirm-title" className="prompt__title">
        {title}
      </h3>
      <p id="confirm-text" className="prompt__text">
        {text}
      </p>
      <div className="prompt__actions">
        <button type="button" className="button button--secondary" autoFocus onClick={onCancel}>
          {cancelLabel}
        </button>
        <button type="button" className="button button--danger" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </div>
  </Overlay>
);
