import { save as pickDestination } from '@tauri-apps/plugin-dialog';
import type { Terminal } from '@xterm/xterm';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { appendOutput, writeOutput } from '../backend';
import type { Connection } from '../connections/types';
import { LineAssembler } from './lineAssembler';
import { outputFileName, outputHeader, scrollbackLines } from './outputFile';

const FLUSH_INTERVAL_MS = 1000;
const NOTICE_MS = 5000;
const FILTERS = [{ name: 'Text', extensions: ['txt', 'log'] }];

export type Recording = {
  file: string;
  startedAt: number;
  lines: number;
};

export type OutputNotice = { kind: 'saved'; file: string; lines: number } | { kind: 'error'; detail: string };

type Recorder = {
  path: string;
  file: string;
  startedAt: number;
  lines: number;
  pending: string[];
  decoder: TextDecoder;
  assembler: LineAssembler;
  timer: number;
};

const fileNameOf = (path: string) => path.split(/[\\/]/).pop() ?? path;

export const useOutputCapture = (
  terminalRef: RefObject<Terminal | null>,
  label: string,
  connection: Connection,
  onRecordingChange: (isRecording: boolean) => void,
) => {
  const [recording, setRecording] = useState<Recording | null>(null);
  const [notice, setNotice] = useState<OutputNotice | null>(null);
  const recorderRef = useRef<Recorder | null>(null);
  const contextRef = useRef({ label, connection, onRecordingChange });
  contextRef.current = { label, connection, onRecordingChange };

  const showNotice = useCallback((next: OutputNotice) => {
    setNotice(next);
    window.setTimeout(() => setNotice((current) => (current === next ? null : current)), NOTICE_MS);
  }, []);

  const flush = useCallback(
    (recorder: Recorder) => {
      if (recorder.pending.length === 0) {
        return;
      }
      const chunk = `${recorder.pending.join('\n')}\n`;
      recorder.pending = [];
      appendOutput(recorder.path, chunk).catch((error: unknown) => showNotice({ kind: 'error', detail: String(error) }));
    },
    [showNotice],
  );

  const onOutput = useCallback((bytes: Uint8Array) => {
    const recorder = recorderRef.current;
    if (!recorder) {
      return;
    }
    const lines = recorder.assembler.feed(recorder.decoder.decode(bytes, { stream: true }));
    if (lines.length > 0) {
      recorder.pending.push(...lines);
      recorder.lines += lines.length;
    }
  }, []);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder) {
      return;
    }
    recorderRef.current = null;
    window.clearInterval(recorder.timer);
    const rest = recorder.assembler.feed(recorder.decoder.decode());
    recorder.pending.push(...rest);
    const unfinished = recorder.assembler.flush();
    if (unfinished !== null) {
      recorder.pending.push(unfinished);
    }
    recorder.lines += rest.length + (unfinished === null ? 0 : 1);
    flush(recorder);
    setRecording(null);
    contextRef.current.onRecordingChange(false);
    showNotice({ kind: 'saved', file: recorder.file, lines: recorder.lines });
  }, [flush, showNotice]);

  const startRecording = useCallback(async () => {
    if (recorderRef.current) {
      return;
    }
    const now = new Date();
    const { label: name, connection: target } = contextRef.current;
    try {
      const path = await pickDestination({ defaultPath: outputFileName(name, now), filters: FILTERS });
      if (!path || recorderRef.current) {
        return;
      }
      await writeOutput(path, outputHeader(name, target, now));
      const recorder: Recorder = {
        path,
        file: fileNameOf(path),
        startedAt: Date.now(),
        lines: 0,
        pending: [],
        decoder: new TextDecoder(),
        assembler: new LineAssembler(),
        timer: 0,
      };
      recorder.timer = window.setInterval(() => {
        flush(recorder);
        setRecording((current) => current && { ...current, lines: recorder.lines });
      }, FLUSH_INTERVAL_MS);
      recorderRef.current = recorder;
      setRecording({ file: recorder.file, startedAt: recorder.startedAt, lines: 0 });
      contextRef.current.onRecordingChange(true);
    } catch (error) {
      showNotice({ kind: 'error', detail: String(error) });
    }
  }, [flush, showNotice]);

  const saveScrollback = useCallback(async () => {
    const terminal = terminalRef.current;
    if (!terminal) {
      return;
    }
    const now = new Date();
    const { label: name, connection: target } = contextRef.current;
    try {
      const path = await pickDestination({ defaultPath: outputFileName(name, now), filters: FILTERS });
      if (!path) {
        return;
      }
      const lines = scrollbackLines(terminal.buffer.normal);
      await writeOutput(path, `${outputHeader(name, target, now)}${lines.join('\n')}\n`);
      showNotice({ kind: 'saved', file: fileNameOf(path), lines: lines.length });
    } catch (error) {
      showNotice({ kind: 'error', detail: String(error) });
    }
  }, [showNotice, terminalRef]);

  useEffect(() => stopRecording, [stopRecording]);

  return { recording, notice, onOutput, saveScrollback, startRecording, stopRecording };
};
