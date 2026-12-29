import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { RouteResult } from '../connections/route';
import type { Connection } from '../connections/types';
import { formatBackendMessage } from '../i18n/backendMessage';
import { useI18n } from '../i18n/useI18n';
import type { SessionStatus } from '../sessions/useSessions';
import { useSettings } from '../settings/useSettings';
import { FilesPanel } from '../files/FilesPanel';
import type { SnippetRequest } from '../snippets/types';
import type { BroadcastInfo } from '../broadcast/BroadcastStatus';
import type { Writer } from '../broadcast/useBroadcast';
import { RecordingBar } from '../output/RecordingBar';
import { useOutputCapture } from '../output/useOutputCapture';
import { acceptRemoteCopies, copySelection, pasteInto } from './clipboard';
import { HostKeyChanged, type ChangedHostKey } from './HostKeyChanged';
import { HostKeyPrompt } from './HostKeyPrompt';
import { PaneHeader } from './PaneHeader';
import { QuestionsPrompt } from './QuestionsPrompt';
import { SecretPrompt } from './SecretPrompt';
import { SecurityRequest } from './SecurityRequest';
import { identityOf } from '../ui/identity';
import { matchShortcut } from './shortcuts';
import { createSshSession, type SessionPrompt, type SshSession } from './sshSession';
import { terminalFont } from './font';
import { redrawGlyphs, shareGlyphs } from './glyphCache';
import { TERMINAL_FONT, terminalTheme } from './terminalTheme';
import { TerminalSearch, type SearchDirection } from './TerminalSearch';

type TerminalPaneProps = {
  connection: Connection;
  route: RouteResult;
  label: string;
  fontSize: number;
  isVisible: boolean;
  isFocused: boolean;
  isSplit: boolean;
  onBlockedChange: (isBlocked: boolean) => void;
  onCloseTab: () => void;
  showFiles: boolean;
  onCloseFiles: () => void;
  onFocus: () => void;
  onStatusChange: (status: SessionStatus) => void;
  snippetRequest: SnippetRequest | null;
  broadcast: BroadcastInfo | null;
  onStopBroadcast: () => void;
  onInput: (data: string) => void;
  onWriterChange: (writer: Writer | null) => void;
  outputRequest: OutputRequest | null;
  onRecordingChange: (isRecording: boolean) => void;
};

export type OutputRequest = {
  sessionId: string;
  kind: 'save' | 'record' | 'stop';
  nonce: number;
};

// xterm multiplies the font's own line box: this gives the 19px rows of a 13px font.
const LINE_HEIGHT = 1.12;

const openLink = (event: MouseEvent, uri: string) => {
  if (event.ctrlKey || event.metaKey) {
    openUrl(uri).catch((error: unknown) => console.warn('Could not open link', error));
  }
};

export const TerminalPane = ({
  connection,
  route,
  label,
  fontSize,
  isVisible,
  isFocused,
  isSplit,
  onBlockedChange,
  onCloseTab,
  showFiles,
  onCloseFiles,
  onFocus,
  onStatusChange,
  snippetRequest,
  broadcast,
  onStopBroadcast,
  onInput,
  onWriterChange,
  outputRequest,
  onRecordingChange,
}: TerminalPaneProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const sessionRef = useRef<SshSession | null>(null);
  const onStatusChangeRef = useRef(onStatusChange);
  const onInputRef = useRef(onInput);
  onInputRef.current = onInput;
  const onWriterChangeRef = useRef(onWriterChange);
  onWriterChangeRef.current = onWriterChange;
  const connectionRef = useRef(connection);
  const routeRef = useRef(route);
  routeRef.current = route;
  const fontSizeRef = useRef(fontSize);
  const { messages } = useI18n();
  const messagesRef = useRef(messages);
  const { settings, resolvedTheme } = useSettings();
  const settingsRef = useRef(settings);
  const themeRef = useRef(resolvedTheme);
  const [prompt, setPrompt] = useState<SessionPrompt | null>(null);
  const [changedKey, setChangedKey] = useState<ChangedHostKey | null>(null);
  const onBlockedChangeRef = useRef(onBlockedChange);
  onBlockedChangeRef.current = onBlockedChange;

  useEffect(() => {
    onBlockedChangeRef.current(changedKey !== null);
  }, [changedKey]);
  const output = useOutputCapture(terminalRef, label, connection, onRecordingChange);
  const onOutputRef = useRef(output.onOutput);
  onOutputRef.current = output.onOutput;

  useEffect(() => {
    if (!outputRequest) {
      return;
    }
    if (outputRequest.kind === 'save') {
      void output.saveScrollback();
    } else if (outputRequest.kind === 'record') {
      void output.startRecording();
    } else {
      output.stopRecording();
    }
  }, [outputRequest]);
  const [isSearchOpen, setSearchOpen] = useState(false);
  const [backendSessionId, setBackendSessionId] = useState<string | null>(null);

  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal || !snippetRequest) {
      return;
    }
    terminal.paste(snippetRequest.command);
    if (snippetRequest.run) {
      terminal.input('\r');
    }
    terminal.focus();
  }, [snippetRequest]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    connectionRef.current = connection;
  }, [connection]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    themeRef.current = resolvedTheme;
    const terminal = terminalRef.current;
    if (terminal) {
      terminal.options.theme = terminalTheme(resolvedTheme, connection.environment);
    }
  }, [resolvedTheme, connection.environment]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const terminal = new Terminal({
      fontFamily: TERMINAL_FONT,
      fontSize: fontSizeRef.current,
      lineHeight: LINE_HEIGHT,
      cursorBlink: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      drawBoldTextInBrightColors: false,
      // Only the text that would be hard to read on its own cell background is adjusted.
      minimumContrastRatio: 4.5,
      cursorStyle: 'block',
      scrollback: 10000,
      macOptionClickForcesSelection: true,
      // The pane draws the background, which lets the window's glass through on macOS.
      allowTransparency: true,
      theme: terminalTheme(themeRef.current, connectionRef.current.environment),
    });
    const fit = new FitAddon();
    const search = new SearchAddon();
    terminal.loadAddon(fit);
    terminal.loadAddon(search);
    terminal.loadAddon(new WebLinksAddon(openLink));
    acceptRemoteCopies(terminal);
    terminal.open(container);
    const unshareGlyphs = shareGlyphs(terminal);
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      terminal.loadAddon(webgl);
    } catch (error) {
      console.warn('WebGL renderer unavailable, falling back to the default renderer', error);
    }
    if (container.offsetParent !== null) {
      fit.fit();
    }
    // If the font was slower than the startup limit, the cells are measured again when it arrives,
    // however late.
    void terminalFont(document.fonts).then(
      () => {
        if (terminalRef.current !== terminal) {
          return;
        }
        terminal.options.fontFamily = 'monospace';
        terminal.options.fontFamily = TERMINAL_FONT;
        redrawGlyphs();
        if (container.offsetParent !== null) {
          fit.fit();
        }
      },
      (error: unknown) => console.warn('Terminal font unavailable', error),
    );

    terminal.attachCustomKeyEventHandler((event) => {
      const shortcut = matchShortcut(event);
      if (!shortcut) {
        return true;
      }
      if (event.type === 'keydown') {
        if (shortcut === 'search') {
          event.preventDefault();
          setSearchOpen(true);
        } else if (shortcut === 'copy') {
          event.preventDefault();
          copySelection(terminal);
        } else if (shortcut === 'paste') {
          event.preventDefault();
          pasteInto(terminal);
        }
      }
      return false;
    });

    const handleMouseUp = () => {
      if (settingsRef.current.copyOnSelect && terminal.hasSelection()) {
        copySelection(terminal);
      }
    };
    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      if (!settingsRef.current.rightClickPaste) {
        return;
      }
      if (terminal.hasSelection()) {
        copySelection(terminal);
        terminal.clearSelection();
      } else {
        pasteInto(terminal);
      }
      terminal.focus();
    };
    container.addEventListener('mouseup', handleMouseUp);
    container.addEventListener('contextmenu', handleContextMenu);

    const session = createSshSession(terminal, () => connectionRef.current, {
      onStatus: (status) => {
        onStatusChangeRef.current(status);
        setBackendSessionId(status === 'connected' ? sessionRef.current?.currentSessionId() ?? null : null);
      },
      onPrompt: setPrompt,
      onHostKeyChanged: setChangedKey,
      messages: () => messagesRef.current,
      currentRoute: () => routeRef.current,
      onInput: (data) => onInputRef.current(data),
      onOutput: (data) => onOutputRef.current(data),
    });
    onWriterChangeRef.current((data) => session.write(data));
    const observer = new ResizeObserver(() => {
      if (container.offsetParent !== null) {
        fit.fit();
      }
    });
    observer.observe(container);
    terminalRef.current = terminal;
    fitRef.current = fit;
    searchRef.current = search;
    sessionRef.current = session;
    return () => {
      observer.disconnect();
      container.removeEventListener('mouseup', handleMouseUp);
      container.removeEventListener('contextmenu', handleContextMenu);
      onWriterChangeRef.current(null);
      session.dispose();
      unshareGlyphs();
      terminal.dispose();
      terminalRef.current = null;
      fitRef.current = null;
      searchRef.current = null;
      sessionRef.current = null;
      setPrompt(null);
      setChangedKey(null);
      setSearchOpen(false);
    };
  }, [connection.id]);

  useEffect(() => {
    fontSizeRef.current = fontSize;
    const terminal = terminalRef.current;
    if (!terminal || terminal.options.fontSize === fontSize) {
      return;
    }
    terminal.options.fontSize = fontSize;
    if (containerRef.current?.offsetParent) {
      fitRef.current?.fit();
    }
  }, [fontSize]);

  useEffect(() => {
    if (!isVisible) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      fitRef.current?.fit();
      if (isFocused && !prompt && !changedKey && !isSearchOpen) {
        terminalRef.current?.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [isVisible, isFocused, prompt, changedKey, isSearchOpen]);

  const handleFind = (query: string, direction: SearchDirection, incremental: boolean) => {
    const search = searchRef.current;
    if (!search || !query) {
      terminalRef.current?.clearSelection();
      return;
    }
    if (direction === 'next') {
      search.findNext(query, { incremental });
    } else {
      search.findPrevious(query);
    }
  };

  const secretMessage = prompt?.kind === 'secret' ? formatBackendMessage(messages.backend, prompt.message) : '';

  return (
    <section
      className={`pane${isVisible ? ' pane--visible' : ''}${isFocused ? ' pane--focused' : ''}`}
      data-tone={connection.environment === 'prod' ? 'production' : 'normal'}
      aria-label={label}
      aria-hidden={!isVisible}
    >
      <PaneHeader
        connection={connection}
        label={label}
        isSplit={isSplit}
        isFocused={isFocused}
        broadcast={broadcast}
        onFocus={onFocus}
        onStopBroadcast={onStopBroadcast}
      />
      <RecordingBar recording={output.recording} notice={output.notice} onStop={output.stopRecording} />
      <div className="pane__body">
        <div className="pane__screen">
          {/* Under a request, it would keep the Tab key for itself. */}
          <div className="pane__terminal" ref={containerRef} inert={prompt !== null} onMouseDown={onFocus} />
        {changedKey && (
          <HostKeyChanged
            change={changedKey}
            isFocused={isFocused && isVisible}
            onRetry={() => sessionRef.current?.retry()}
            onCloseTab={onCloseTab}
          />
        )}
        {isSearchOpen && <TerminalSearch onFind={handleFind} onClose={() => setSearchOpen(false)} />}
        {prompt && (
          <SecurityRequest
            key={identityOf(prompt)}
            isHidden={!isVisible}
            onCancel={
              prompt.kind === 'questions'
                ? () => sessionRef.current?.answerQuestions(null)
                : prompt.kind === 'secret'
                  ? () => sessionRef.current?.cancelPrompt()
                  : undefined
            }
          >
            {prompt.kind === 'hostKey' ? (
              <HostKeyPrompt
                host={prompt.host}
                algorithm={prompt.algorithm}
                fingerprint={prompt.fingerprint}
                knownAlgorithms={prompt.knownAlgorithms}
                onAnswer={(accept) => sessionRef.current?.answerHostKey(accept)}
              />
            ) : prompt.kind === 'questions' ? (
              <QuestionsPrompt
                key={prompt.questions.map((question) => question.text).join('\n')}
                server={prompt.server}
                name={prompt.name}
                instructions={prompt.instructions}
                questions={prompt.questions}
                onSubmit={(answers) => sessionRef.current?.answerQuestions(answers)}
                onCancel={() => sessionRef.current?.answerQuestions(null)}
              />
            ) : (
              <SecretPrompt
                key={secretMessage}
                secretKind={prompt.secretKind}
                message={secretMessage}
                onSubmit={(secret, remember) => sessionRef.current?.submitSecret(secret, remember)}
                onCancel={() => sessionRef.current?.cancelPrompt()}
              />
            )}
          </SecurityRequest>
        )}
        </div>
        {showFiles && <FilesPanel sessionId={backendSessionId} onClose={onCloseFiles} />}
      </div>
    </section>
  );
};
