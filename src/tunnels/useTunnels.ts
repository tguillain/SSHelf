import { Channel } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  sshAnswerAuthPrompt,
  sshAnswerHostKey,
  toConnectError,
  tunnelHostKeySessionId,
  tunnelStart,
  tunnelStop,
  type ForwardStatus,
  type HopSecret,
  type SessionEvent,
} from '../backend';
import type { RouteResult } from '../connections/route';
import { withSecret } from '../connections/secrets';
import type { Connection } from '../connections/types';
import type { BackendMessage } from '../i18n/backendMessage';
import type { SessionPrompt } from '../terminal/sshSession';
import { isDropped, RETRY_DELAYS_MS, retryDelay } from '../connections/retry';

export type TunnelStatus = 'connecting' | 'on' | 'failed';

export type TunnelRun = {
  status: TunnelStatus;
  forwards: ForwardStatus[];
  error: BackendMessage | null;
  prompt: SessionPrompt | null;
  reconnectAttempt: number | null;
};

export const MAX_RECONNECT_ATTEMPTS = RETRY_DELAYS_MS.length;

export type TunnelDisplayStatus = TunnelStatus | 'reconnecting';

export const displayStatus = (run: TunnelRun | undefined): TunnelDisplayStatus | null => {
  if (!run) {
    return null;
  }
  return run.reconnectAttempt !== null && run.status === 'connecting' ? 'reconnecting' : run.status;
};

const STARTING: TunnelRun = { status: 'connecting', forwards: [], error: null, prompt: null, reconnectAttempt: null };

type PendingRetry = {
  connection: Connection;
  attempt: number;
  timer: number;
};

type Start = (connection: Connection, retryAttempt?: number | null) => Promise<void>;

export const useTunnels = (routeOf: (connection: Connection) => RouteResult) => {
  const routeOfRef = useRef(routeOf);
  routeOfRef.current = routeOf;
  const secrets = useRef(new Map<string, HopSecret[]>());
  const [runs, setRuns] = useState<Record<string, TunnelRun>>({});
  const attempts = useRef(new Map<string, number>());
  const retries = useRef(new Map<string, PendingRetry>());
  const startRef = useRef<Start | null>(null);

  const patch = useCallback((connectionId: string, changes: Partial<TunnelRun>) => {
    setRuns((current) => ({ ...current, [connectionId]: { ...(current[connectionId] ?? STARTING), ...changes } }));
  }, []);

  const clearRetry = useCallback((connectionId: string) => {
    const pending = retries.current.get(connectionId);
    if (pending) {
      window.clearTimeout(pending.timer);
      retries.current.delete(connectionId);
    }
    return pending ?? null;
  }, []);

  const forget = useCallback(
    (connectionId: string) => {
      clearRetry(connectionId);
      attempts.current.delete(connectionId);
      setRuns((current) => {
        const { [connectionId]: _removed, ...rest } = current;
        return rest;
      });
    },
    [clearRetry],
  );

  const retryNow = useCallback(
    (connectionId: string) => {
      const pending = clearRetry(connectionId);
      if (pending) {
        void startRef.current?.(pending.connection, pending.attempt);
      }
    },
    [clearRetry],
  );

  const scheduleRetry = useCallback(
    (connection: Connection, attempt: number, reason: BackendMessage) => {
      const id = connection.id;
      clearRetry(id);
      const delay = retryDelay(attempt);
      if (delay === null) {
        patch(id, { status: 'failed', error: reason, forwards: [], prompt: null, reconnectAttempt: null });
        return;
      }
      patch(id, { status: 'connecting', error: reason, forwards: [], prompt: null, reconnectAttempt: attempt });
      const timer = window.setTimeout(() => retryNow(id), delay);
      retries.current.set(id, { connection, attempt, timer });
    },
    [clearRetry, patch, retryNow],
  );

  const start = useCallback<Start>(
    async (connection, retryAttempt = null) => {
      const id = connection.id;
      clearRetry(id);
      const route = routeOfRef.current(connection);
      if (!route.ok) {
        const message: BackendMessage =
          route.problem === 'loop' ? { key: 'jumpLoop', name: route.name } : { key: 'jumpHostMissing', name: route.name };
        patch(id, { ...STARTING, status: 'failed', error: message });
        return;
      }
      const attempt = (attempts.current.get(id) ?? 0) + 1;
      attempts.current.set(id, attempt);
      const isCurrent = () => attempts.current.get(id) === attempt;
      patch(id, { ...STARTING, reconnectAttempt: retryAttempt });

      const events = new Channel<SessionEvent>();
      events.onmessage = (event) => {
        if (!isCurrent()) {
          return;
        }
        if (event.kind === 'authPrompt') {
          patch(id, {
            prompt: {
              kind: 'questions',
              server: event.server,
              name: event.name,
              instructions: event.instructions,
              questions: event.questions,
            },
          });
        } else if (event.kind === 'hostKeyPrompt') {
          patch(id, {
            prompt: {
              kind: 'hostKey',
              host: event.host,
              port: event.port,
              algorithm: event.algorithm,
              fingerprint: event.fingerprint,
              knownAlgorithms: event.knownAlgorithms,
            },
          });
        } else if (event.kind === 'closed') {
          if (event.reason.key === 'tunnelsStopped') {
            forget(id);
          } else if (isDropped(event.reason)) {
            scheduleRetry(connection, 1, event.reason);
          } else {
            patch(id, { status: 'failed', error: event.reason, forwards: [], reconnectAttempt: null });
          }
        }
      };

      try {
        const forwards = await tunnelStart(
          { connection, route: route.route, secrets: secrets.current.get(id) ?? [] },
          events,
        );
        if (!isCurrent()) {
          return;
        }
        const isAnyOpen = forwards.some((forward) => forward.error === null);
        patch(id, { status: isAnyOpen ? 'on' : 'failed', forwards, error: null, prompt: null, reconnectAttempt: null });
      } catch (raw) {
        if (!isCurrent()) {
          return;
        }
        const error = toConnectError(raw);
        const needsSecret = error.code === 'passwordRequired' || error.code === 'passphraseRequired';
        if (needsSecret && retryAttempt === null) {
          patch(id, {
            prompt: {
              kind: 'secret',
              secretKind: error.code === 'passwordRequired' ? 'password' : 'passphrase',
              message: error.message,
              connectionId: error.connectionId ?? id,
            },
          });
          return;
        }
        if (retryAttempt !== null && (error.code === 'network' || error.code === 'timeout')) {
          scheduleRetry(connection, retryAttempt + 1, error.message);
          return;
        }
        patch(id, { status: 'failed', error: error.message, prompt: null, reconnectAttempt: null });
      }
    },
    [clearRetry, forget, patch, scheduleRetry],
  );

  startRef.current = start;

  useEffect(() => {
    const pending = retries.current;
    const handleOnline = () => {
      for (const connectionId of [...pending.keys()]) {
        retryNow(connectionId);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
      for (const { timer } of pending.values()) {
        window.clearTimeout(timer);
      }
    };
  }, [retryNow]);

  const stop = useCallback(
    (connectionId: string) => {
      forget(connectionId);
      tunnelStop(connectionId).catch((error: unknown) => console.warn('Could not stop the tunnels', error));
    },
    [forget],
  );

  const submitSecret = useCallback(
    (connection: Connection, hopId: string, value: string, remember: boolean) => {
      const id = connection.id;
      secrets.current.set(id, withSecret(secrets.current.get(id) ?? [], { connectionId: hopId, value, remember }));
      void startRef.current?.(connection);
    },
    [],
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

  const answerQuestions = useCallback(
    (connectionId: string, answers: string[] | null) => {
      patch(connectionId, { prompt: null });
      sshAnswerAuthPrompt(tunnelHostKeySessionId(connectionId), answers).catch((error: unknown) =>
        console.warn('Could not answer the login questions', error),
      );
    },
    [patch],
  );

  return { runs, start, stop, submitSecret, answerHostKey, answerQuestions, cancel: forget };
};
