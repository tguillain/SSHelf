import type { BackendMessage } from '../i18n/backendMessage';

export const RETRY_DELAYS_MS = [2_000, 5_000, 15_000];

const DROPPED: BackendMessage['key'][] = ['connectionLost', 'closedByServer', 'serverUnresponsive', 'networkError', 'tcpTimeout', 'tcpUnreachable', 'handshakeTimeout'];

export const isDropped = (reason: BackendMessage) => DROPPED.includes(reason.key);

export const retryDelay = (attempt: number): number | null => RETRY_DELAYS_MS[attempt - 1] ?? null;
