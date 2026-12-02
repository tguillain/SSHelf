import { useCallback, useRef, useState } from 'react';
import { isTerminalReply } from './terminalReplies';

export type Writer = (data: string) => void;

export const useBroadcast = () => {
  const [receivers, setReceivers] = useState<ReadonlySet<string> | null>(null);
  const receiversRef = useRef(receivers);
  receiversRef.current = receivers;
  const writers = useRef(new Map<string, Writer>());

  const start = useCallback((sessionIds: string[]) => setReceivers(new Set(sessionIds)), []);

  const stop = useCallback(() => setReceivers(null), []);

  const toggleTab = useCallback((sessionId: string) => {
    setReceivers((current) => {
      if (!current) {
        return current;
      }
      const next = new Set(current);
      if (!next.delete(sessionId)) {
        next.add(sessionId);
      }
      return next;
    });
  }, []);

  const registerWriter = useCallback((sessionId: string, writer: Writer | null) => {
    if (writer) {
      writers.current.set(sessionId, writer);
    } else {
      writers.current.delete(sessionId);
    }
  }, []);

  const relay = useCallback((sourceId: string, data: string) => {
    const current = receiversRef.current;
    if (!current?.has(sourceId) || isTerminalReply(data)) {
      return;
    }
    for (const sessionId of current) {
      if (sessionId !== sourceId) {
        writers.current.get(sessionId)?.(data);
      }
    }
  }, []);

  return { receivers, isOn: receivers !== null, start, stop, toggleTab, registerWriter, relay };
};
