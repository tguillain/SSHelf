import type { Tunnel, TunnelKind } from '../connections/types';
import type { Messages } from '../i18n/types';

export type ForwardRow = {
  address: string;
  target: string;
  copy: string;
};

export const describeForward = (
  kind: TunnelKind,
  port: number,
  tunnel: Tunnel | undefined,
  text: Messages['tunnels'],
): ForwardRow => {
  const local = `localhost:${port}`;
  switch (kind) {
    case 'remote':
      return {
        address: text.onServer(port),
        target: tunnel ? `← ${text.fromComputer(`${tunnel.localHost ?? 'localhost'}:${tunnel.localPort}`)}` : '',
        copy: local,
      };
    case 'socks':
      return { address: local, target: '', copy: `socks5h://${local}` };
    case 'local':
      return { address: local, target: tunnel ? `→ ${tunnel.remoteHost}:${tunnel.remotePort}` : '', copy: local };
  }
};
