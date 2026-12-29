import { emit, listen } from '@tauri-apps/api/event';
import { useEffect, useRef } from 'react';
import { isMac } from './ui/platform';

// On macOS the settings have their own window, hence their own page: what one window changes is
// sent to the other. The value goes with the message, since localStorage may reach it later.
type SharedChange = { key: string; value: unknown; from: string };

const params = new URLSearchParams(window.location.search);

/** The tab the settings window opens on, or null in the main window. */
export const settingsTab = params.get('settings');

const from = settingsTab === null ? 'main' : 'settings';

export const announce = (key: string, value: unknown) => {
  if (isMac) {
    emit('shared-state', { key, value, from } satisfies SharedChange).catch((error: unknown) =>
      console.warn('Could not tell the other window', error),
    );
  }
};

export const useShared = <Value>(key: string, onChange: (value: Value) => void) => {
  const handlerRef = useRef(onChange);
  handlerRef.current = onChange;

  useEffect(() => {
    if (!isMac) {
      return;
    }
    const unlisten = listen<SharedChange>('shared-state', ({ payload }) => {
      if (payload.key === key && payload.from !== from) {
        handlerRef.current(payload.value as Value);
      }
    });
    return () => {
      void unlisten.then((stop) => stop()).catch(() => undefined);
    };
  }, [key]);
};
