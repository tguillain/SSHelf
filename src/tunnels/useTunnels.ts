import { Channel } from '@tauri-apps/api/core';
import { useCallback, useRef, useState } from 'react';
import {
  sshAnswerHostKey,
  toConnectError,
  tunnelHostKeySessionId,
  tunnelStart,
  tunnelStop,
  type ForwardStatus,
  type SessionEvent,
} from '../backend';
import type { Connection } from '../connections/types';
import type { BackendMessage } from '../i18n/backendMessage';
import type { SessionPrompt } from '../terminal/sshSession';

export type TunnelStatus = 'connecting' | 'on' | 'failed';

export type TunnelRun = {
  status: TunnelStatus;
  forwards: ForwardStatus[];
  error: BackendMessage | null;
  prompt: SessionPrompt | null;
};

const STARTING: TunnelRun = { status: 'connecting', forwards: [], error: null, prompt: null };

export const useTunnels = () => {
  const [runs, setRuns] = useState<Record<string, TunnelRun>>({});
  const attempts = useRef(new Map<string, number>());

  const patch = useCallback((connectionId: string, changes: Partial<TunnelRun>) => {
    setRuns((current) => ({ ...current, [connectionId]: { ...(current[connectionId] ?? STARTING), ...changes } }));
  }, []);

  const forget = useCallback((connectionId: string) => {
    attempts.current.delete(connectionId);
    setRuns((current) => {
      const { [connectionId]: _removed, ...rest } = current;
      return rest;
    });
  }, []);

  const start = useCallback(
    async (connection: Connection, secret: string | null = null, rememberSecret = false) => {
      const id = connection.id;
      const attempt = (attempts.current.get(id) ?? 0) + 1;
      attempts.current.set(id, attempt);
      const isCurrent = () => attempts.current.get(id) === attempt;
      patch(id, STARTING);

      const events = new Channel<SessionEvent>();
      events.onmessage = (event) => {
        if (!isCurrent()) {
          return;
        }
        if (event.kind === 'hostKeyPrompt') {
          patch(id, { prompt: { kind: 'hostKey', algorithm: event.algorithm, fingerprint: event.fingerprint } });
        } else if (event.kind === 'closed') {
          if (event.reason.key === 'tunnelsStopped') {
            forget(id);
          } else {
            patch(id, { status: 'failed', error: event.reason, forwards: [] });
          }
        }
      };

      try {
        const forwards = await tunnelStart({ connection, secret, rememberSecret }, events);
        if (!isCurrent()) {
          return;
        }
        const isAnyOpen = forwards.some((forward) => forward.error === null);
        patch(id, { status: isAnyOpen ? 'on' : 'failed', forwards, error: null, prompt: null });
      } catch (raw) {
        if (!isCurrent()) {
          return;
        }
        const error = toConnectError(raw);
        if (error.code === 'passwordRequired' || error.code === 'passphraseRequired') {
          patch(id, {
            prompt: {
              kind: 'secret',
              secretKind: error.code === 'passwordRequired' ? 'password' : 'passphrase',
              message: error.message,
            },
          });
          return;
        }
        patch(id, { status: 'failed', error: error.message, prompt: null });
      }
    },
    [forget, patch],
  );

  const stop = useCallback(
    (connectionId: string) => {
      forget(connectionId);
      tunnelStop(connectionId).catch((error: unknown) => console.warn('Could not stop the tunnels', error));
    },
    [forget],
  );

  const answerHostKey = useCallback(
    (connectionId: string, accept: boolean) => {
      patch(connectionId, { prompt: null });
      sshAnswerHostKey(tunnelHostKeySessionId(connectionId), accept).catch((error: unknown) =>
        console.warn('Could not answer the host key prompt', error),
      );
    },
    [patch],
  );

  return { runs, start, stop, answerHostKey, cancel: forget };
};
