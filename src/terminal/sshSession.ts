import { Channel } from '@tauri-apps/api/core';
import type { Terminal } from '@xterm/xterm';
import {
  sshAnswerHostKey,
  sshClose,
  sshConnect,
  sshResize,
  sshWrite,
  toConnectError,
  type HopSecret,
  type SessionEvent,
} from '../backend';
import type { RouteResult } from '../connections/route';
import { withSecret } from '../connections/secrets';
import type { Connection } from '../connections/types';
import { formatBackendMessage, type BackendMessage } from '../i18n/backendMessage';
import type { Messages } from '../i18n/types';
import type { SessionStatus } from '../sessions/useSessions';
import { authFailureHints } from './authHints';

const paint = (code: string) => (text: string) => `\x1b[${code}m${text}\x1b[0m`;
const dim = paint('90');
const blue = paint('34');
const yellow = paint('33');
const red = paint('31');

const NEWLINE = '\r\n';

export type SecretKind = 'password' | 'passphrase';

export type SessionPrompt =
  | { kind: 'hostKey'; host: string; port: number; algorithm: string; fingerprint: string }
  | { kind: 'secret'; secretKind: SecretKind; message: BackendMessage; connectionId: string };

export type SessionCallbacks = {
  currentRoute: () => RouteResult;
  onStatus: (status: SessionStatus) => void;
  onPrompt: (prompt: SessionPrompt | null) => void;
  messages: () => Messages;
};

export type SshSession = {
  answerHostKey: (accept: boolean) => void;
  submitSecret: (secret: string, remember: boolean) => void;
  cancelPrompt: () => void;
  dispose: () => void;
  currentSessionId: () => string | null;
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
  let secrets: HopSecret[] = [];
  let pendingSecretFor: string | null = null;

  const describe = (message: BackendMessage) => formatBackendMessage(callbacks.messages().backend, message);

  const setPhase = (next: Exclude<Phase, 'disposed'>) => {
    if (phase === 'disposed') {
      return;
    }
    phase = next;
    callbacks.onStatus(next);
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
    const id = crypto.randomUUID();
    sessionId = id;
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
      } else if (event.kind === 'hostKeyPrompt') {
        isAwaitingHostKey = true;
        callbacks.onPrompt({
          kind: 'hostKey',
          host: event.host,
          port: event.port,
          algorithm: event.algorithm,
          fingerprint: event.fingerprint,
        });
      } else {
        showClosed(describe(event.reason), yellow);
      }
    };

    const output = new Channel<ArrayBuffer>();
    output.onmessage = (data) => {
      if (sessionId === id) {
        terminal.write(new Uint8Array(data));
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
        setPhase('connected');
        void sshResize(id, terminal.cols, terminal.rows);
      }
    } catch (raw) {
      if (sessionId !== id || phase === 'disposed') {
        return;
      }
      isAwaitingHostKey = false;
      callbacks.onPrompt(null);
      const error = toConnectError(raw);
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
      const hints = error.code === 'authFailed' ? authFailureHints(error.message, callbacks.messages().terminal.authHelp) : [];
      showClosed(`✗ ${describe(error.message)}`, red, hints);
    }
  };

  const dataSubscription = terminal.onData((data) => {
    if (phase === 'connected' && sessionId) {
      void sshWrite(sessionId, data);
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

  void connect();

  return {
    answerHostKey: (accept) => {
      callbacks.onPrompt(null);
      if (sessionId && isAwaitingHostKey) {
        isAwaitingHostKey = false;
        void sshAnswerHostKey(sessionId, accept);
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
    dispose: () => {
      const id = sessionId;
      const wasAwaitingHostKey = isAwaitingHostKey;
      phase = 'disposed';
      sessionId = null;
      dataSubscription.dispose();
      resizeSubscription.dispose();
      if (id && wasAwaitingHostKey) {
        void sshAnswerHostKey(id, false);
      } else if (id) {
        void sshClose(id);
      }
    },
  };
};
