import { Channel } from '@tauri-apps/api/core';
import type { Terminal } from '@xterm/xterm';
import {
  sshAnswerAuthPrompt,
  sshAnswerHostKey,
  sshClose,
  sshConnect,
  sshResize,
  sshWrite,
  toConnectError,
  type AuthQuestion,
  type HopSecret,
  type SessionEvent,
} from '../backend';
import type { RouteResult } from '../connections/route';
import { isDropped, RETRY_DELAYS_MS, retryDelay } from '../connections/retry';
import { withSecret } from '../connections/secrets';
import type { Connection } from '../connections/types';
import { formatBackendMessage, type BackendMessage } from '../i18n/backendMessage';
import type { Messages } from '../i18n/types';
import type { SessionStatus } from '../sessions/useSessions';
import { authFailureHints } from './authHints';
import type { ChangedHostKey } from './HostKeyChanged';

const paint = (code: string) => (text: string) => `\x1b[${code}m${text}\x1b[0m`;
const dim = paint('90');
const blue = paint('34');
const yellow = paint('33');
const red = paint('31');
const green = paint('32');

const NEWLINE = '\r\n';

export type SecretKind = 'password' | 'passphrase';

export type SessionPrompt =
  | { kind: 'hostKey'; host: string; port: number; algorithm: string; fingerprint: string; knownAlgorithms: string[] | null }
  | { kind: 'secret'; secretKind: SecretKind; message: BackendMessage; connectionId: string }
  | { kind: 'questions'; server: string; name: string; instructions: string; questions: AuthQuestion[] };

export type SessionCallbacks = {
  currentRoute: () => RouteResult;
  onStatus: (status: SessionStatus) => void;
  onHostKeyChanged: (change: ChangedHostKey | null) => void;
  onPrompt: (prompt: SessionPrompt | null) => void;
  messages: () => Messages;
  onInput: (data: string) => void;
  onOutput: (data: Uint8Array) => void;
};

export type SshSession = {
  answerHostKey: (accept: boolean) => void;
  answerQuestions: (answers: string[] | null) => void;
  submitSecret: (secret: string, remember: boolean) => void;
  cancelPrompt: () => void;
  dispose: () => void;
  currentSessionId: () => string | null;
  write: (data: string) => void;
  retry: () => void;
};

type Phase = 'connecting' | 'connected' | 'closed' | 'disposed';

export const createSshSession = (
  terminal: Terminal,
  currentConnection: () => Connection,
  callbacks: SessionCallbacks,
): SshSession => {
  let phase: Phase = 'connecting';
  let sessionId: string | null = null;
  let isAwaitingHostKey = false;
  let isAwaitingAnswers = false;
  let secrets: HopSecret[] = [];
  let pendingSecretFor: string | null = null;
  let retryAttempt: number | null = null;
  let retryTimer: number | null = null;
  let wasDropped = false;
  let hasConnectedBefore = false;

  const describe = (message: BackendMessage) => formatBackendMessage(callbacks.messages().backend, message);

  const setPhase = (next: Exclude<Phase, 'disposed'>) => {
    if (phase === 'disposed') {
      return;
    }
    phase = next;
    callbacks.onStatus(next);
  };

  const clearRetryTimer = () => {
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const scheduleReconnect = (attempt: number, reason: BackendMessage) => {
    const delay = retryDelay(attempt);
    if (delay === null) {
      retryAttempt = null;
      wasDropped = true;
      showClosed(`✗ ${describe(reason)}`, red);
      return;
    }
    sessionId = null;
    retryAttempt = attempt;
    setPhase('closed');
    const text = callbacks.messages().terminal;
    terminal.write(
      NEWLINE +
        yellow(describe(reason)) +
        NEWLINE +
        dim(text.reconnectingIn(delay / 1000, attempt, RETRY_DELAYS_MS.length)) +
        NEWLINE,
    );
    retryTimer = window.setTimeout(() => {
      retryTimer = null;
      void connect();
    }, delay);
  };

  const showClosed = (message: string, colorize: (text: string) => string, hints: string[] = []) => {
    sessionId = null;
    const help =
      hints.length > 0
        ? dim(callbacks.messages().terminal.authHelp.title) +
          NEWLINE +
          hints.map((hint) => dim(`  • ${hint}`)).join(NEWLINE) +
          NEWLINE
        : '';
    terminal.write(
      NEWLINE + colorize(message) + NEWLINE + help + dim(callbacks.messages().terminal.retryHint) + NEWLINE,
    );
    setPhase('closed');
  };

  const connect = async () => {
    clearRetryTimer();
    const id = crypto.randomUUID();
    sessionId = id;
    callbacks.onHostKeyChanged(null);
    setPhase('connecting');
    const route = callbacks.currentRoute();
    if (!route.ok) {
      const message: BackendMessage =
        route.problem === 'loop' ? { key: 'jumpLoop', name: route.name } : { key: 'jumpHostMissing', name: route.name };
      showClosed(`✗ ${describe(message)}`, red);
      return;
    }

    const events = new Channel<SessionEvent>();
    events.onmessage = (event) => {
      if (sessionId !== id || phase === 'disposed') {
        return;
      }
      if (event.kind === 'progress') {
        terminal.write(`${blue('→')} ${describe(event.message)}${NEWLINE}`);
      } else if (event.kind === 'authPrompt') {
        isAwaitingAnswers = true;
        callbacks.onPrompt({
          kind: 'questions',
          server: event.server,
          name: event.name,
          instructions: event.instructions,
          questions: event.questions,
        });
      } else if (event.kind === 'hostKeyPrompt') {
        isAwaitingHostKey = true;
        callbacks.onPrompt({
          kind: 'hostKey',
          host: event.host,
          port: event.port,
          algorithm: event.algorithm,
          fingerprint: event.fingerprint,
          knownAlgorithms: event.knownAlgorithms,
        });
      } else {
        if (phase === 'connected' && isDropped(event.reason)) {
          scheduleReconnect(1, event.reason);
        } else {
          showClosed(describe(event.reason), yellow);
        }
      }
    };

    const output = new Channel<ArrayBuffer>();
    output.onmessage = (data) => {
      if (sessionId === id) {
        const bytes = new Uint8Array(data);
        terminal.write(bytes);
        callbacks.onOutput(bytes);
      }
    };

    try {
      await sshConnect(
        {
          sessionId: id,
          connection: currentConnection(),
          route: route.route,
          secrets,
          cols: terminal.cols,
          rows: terminal.rows,
        },
        events,
        output,
      );
      if (phase === 'disposed') {
        void sshClose(id);
        return;
      }
      if (sessionId === id) {
        if (hasConnectedBefore) {
          terminal.write(green(`✓ ${callbacks.messages().terminal.reconnected}`) + NEWLINE);
        }
        hasConnectedBefore = true;
        retryAttempt = null;
        wasDropped = false;
        setPhase('connected');
        void sshResize(id, terminal.cols, terminal.rows);
      }
    } catch (raw) {
      if (sessionId !== id || phase === 'disposed') {
        return;
      }
      isAwaitingHostKey = false;
      isAwaitingAnswers = false;
      callbacks.onPrompt(null);
      const error = toConnectError(raw);
      if (error.code === 'cancelled') {
        retryAttempt = null;
        showClosed(describe(error.message), yellow);
        return;
      }
      if (error.code === 'passwordRequired' || error.code === 'passphraseRequired') {
        sessionId = null;
        pendingSecretFor = error.connectionId ?? currentConnection().id;
        callbacks.onPrompt({
          kind: 'secret',
          secretKind: error.code === 'passwordRequired' ? 'password' : 'passphrase',
          message: error.message,
          connectionId: pendingSecretFor,
        });
        return;
      }
      if (retryAttempt !== null && isDropped(error.message)) {
        scheduleReconnect(retryAttempt + 1, error.message);
        return;
      }
      retryAttempt = null;
      if (error.message.key === 'hostKeyChanged') {
        const { host, fingerprint, line } = error.message;
        callbacks.onHostKeyChanged({ host, fingerprint, line });
      }
      const hints = error.code === 'authFailed' ? authFailureHints(error.message, callbacks.messages().terminal.authHelp) : [];
      showClosed(`✗ ${describe(error.message)}`, red, hints);
    }
  };

  const dataSubscription = terminal.onData((data) => {
    if (phase === 'connected' && sessionId) {
      void sshWrite(sessionId, data);
      callbacks.onInput(data);
    } else if (phase === 'closed' && data === '\r') {
      terminal.write(NEWLINE);
      void connect();
    }
  });

  const resizeSubscription = terminal.onResize(({ cols, rows }) => {
    if (phase === 'connected' && sessionId) {
      void sshResize(sessionId, cols, rows);
    }
  });

  const handleOnline = () => {
    if (phase === 'closed' && (retryTimer !== null || wasDropped)) {
      terminal.write(dim(callbacks.messages().terminal.networkBack) + NEWLINE);
      if (retryAttempt === null) {
        retryAttempt = 1;
      }
      void connect();
    }
  };
  window.addEventListener('online', handleOnline);

  void connect();

  return {
    answerHostKey: (accept) => {
      callbacks.onPrompt(null);
      if (sessionId && isAwaitingHostKey) {
        isAwaitingHostKey = false;
        void sshAnswerHostKey(sessionId, accept);
      }
    },
    answerQuestions: (answers) => {
      callbacks.onPrompt(null);
      if (sessionId && isAwaitingAnswers) {
        isAwaitingAnswers = false;
        void sshAnswerAuthPrompt(sessionId, answers);
      }
    },
    submitSecret: (secret, remember) => {
      callbacks.onPrompt(null);
      secrets = withSecret(secrets, {
        connectionId: pendingSecretFor ?? currentConnection().id,
        value: secret,
        remember,
      });
      pendingSecretFor = null;
      void connect();
    },
    cancelPrompt: () => {
      callbacks.onPrompt(null);
      showClosed(callbacks.messages().terminal.cancelled, yellow);
    },
    currentSessionId: () => (phase === 'connected' ? sessionId : null),
    write: (data) => {
      if (phase === 'connected' && sessionId) {
        void sshWrite(sessionId, data);
      }
    },
    retry: () => {
      if (phase === 'closed') {
        clearRetryTimer();
        terminal.write(NEWLINE);
        void connect();
      }
    },
    dispose: () => {
      const id = sessionId;
      const wasAwaitingHostKey = isAwaitingHostKey;
      const wasAwaitingAnswers = isAwaitingAnswers;
      phase = 'disposed';
      sessionId = null;
      clearRetryTimer();
      window.removeEventListener('online', handleOnline);
      dataSubscription.dispose();
      resizeSubscription.dispose();
      if (id && wasAwaitingHostKey) {
        void sshAnswerHostKey(id, false);
      } else if (id && wasAwaitingAnswers) {
        void sshAnswerAuthPrompt(id, null);
      } else if (id) {
        void sshClose(id);
      }
    },
  };
};
