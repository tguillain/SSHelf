import type { TunnelKind } from './types';

export type PortSide = 'computer' | 'server';

export const listenSide = (kind: TunnelKind): PortSide => (kind === 'remote' ? 'server' : 'computer');
