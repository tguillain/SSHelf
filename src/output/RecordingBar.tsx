import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/useI18n';
import { formatElapsed } from './outputFile';
import type { OutputNotice, Recording } from './useOutputCapture';

type RecordingBarProps = {
  recording: Recording | null;
  notice: OutputNotice | null;
  onStop: () => void;
};

export const RecordingBar = ({ recording, notice, onStop }: RecordingBarProps) => {
  const { messages } = useI18n();
  const text = messages.output;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!recording) {
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  if (recording) {
    return (
      <div className="recording-bar" role="status">
        <span className="recording-bar__dot" aria-hidden="true" />
        <span className="recording-bar__text">
          {text.recording(recording.file, formatElapsed(Math.max(0, now - recording.startedAt)), recording.lines)}
        </span>
        <button type="button" className="button button--ghost recording-bar__stop" onClick={onStop}>
          {text.stop}
        </button>
      </div>
    );
  }
  if (notice) {
    return (
      <div className={`recording-bar${notice.kind === 'error' ? ' recording-bar--error' : ''}`} role="status">
        <span className="recording-bar__text">
          {notice.kind === 'saved' ? text.saved(notice.file, notice.lines) : text.failed(notice.detail)}
        </span>
      </div>
    );
  }
  return null;
};
