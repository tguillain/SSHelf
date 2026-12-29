import type { Channel } from '@tauri-apps/api/core';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import type { ConnectRequest, SessionEvent, TransferEvent, TunnelStartRequest } from '../backend';
import { CHANGED_KEY, CONNECTIONS, PRIVATE_KEYS, REMOTE_ENTRIES, REMOTE_HOME } from './data';
import { PRODUCTION, PRODUCTION_ACCESS_LOG, PRODUCTION_WINDOWS, STAGING_UPGRADE } from './transcripts';

const prompt = (user: string, name: string) => `\x1b[32;1m${user}@${name}\x1b[0m:\x1b[34;1m~\x1b[0m$ `;

const screenOf = (name: string, scenario: string) => {
  if (name === 'web-prod-01') {
    return scenario === 'diffusion' ? PRODUCTION_ACCESS_LOG : scenario === 'windows' ? PRODUCTION_WINDOWS : PRODUCTION;
  }
  return name === 'web-staging-01' ? STAGING_UPGRADE : prompt('deploy', name);
};

type Args = Record<string, unknown>;

export const installDemoBackend = (scenario: string) => {
  mockWindows('main');
  mockIPC((command, payload) => {
    const args = (payload ?? {}) as Args;
    switch (command) {
      case 'load_connections':
        return scenario === 'accueil' ? [] : CONNECTIONS;
      case 'list_private_keys':
        return PRIVATE_KEYS;
      case 'import_ssh_config':
        return [];
      case 'ssh_connect': {
        const { request, events, output } = args as unknown as {
          request: ConnectRequest;
          events: Channel<SessionEvent>;
          output: Channel<ArrayBuffer>;
        };
        const { connection, route } = request;
        if (connection.id === 'git' && scenario === 'cle') {
          return Promise.reject({ code: 'hostKeyChanged', message: { key: 'hostKeyChanged', ...CHANGED_KEY } });
        }
        const { host, port, user } = connection;
        if (scenario === 'contact' || scenario === 'autrecle') {
          const { fingerprint } = CHANGED_KEY;
          events.onmessage({ kind: 'hostKeyPrompt', host, port, algorithm: 'ssh-ed25519', fingerprint, knownAlgorithms: scenario === 'autrecle' ? ['ecdsa-sha2-nistp256'] : null });
          return new Promise(() => undefined);
        }
        if (scenario === 'motdepasse') {
          return Promise.reject({ code: 'passwordRequired', message: { key: 'passwordNeeded', user, host }, connectionId: connection.id });
        }
        if (scenario === 'echec') {
          return Promise.reject({ code: 'network', message: { key: 'tcpUnreachable', host, port, detail: 'Connection refused' } });
        }
        const [jump] = route;
        if (jump && scenario !== 'diffusion') {
          events.onmessage({ kind: 'progress', message: { key: 'through', via: jump.name, host, port } });
          events.onmessage({ kind: 'progress', message: { key: 'authenticating', user } });
        }
        output.onmessage(new TextEncoder().encode(screenOf(connection.name, scenario)).buffer);
        return null;
      }
      case 'tunnel_start': {
        const { request } = args as unknown as { request: TunnelStartRequest };
        return (request.connection.tunnels ?? []).map((tunnel) => ({ tunnelId: tunnel.id, port: tunnel.localPort, error: null }));
      }
      case 'sftp_home':
        return REMOTE_HOME;
      case 'sftp_list':
        return REMOTE_ENTRIES;
      case 'sftp_upload': {
        const { progress } = args as unknown as { progress: Channel<TransferEvent> };
        progress.onmessage({ kind: 'progress', transferred: 62, total: 100, filesDone: 0, filesTotal: 1 });
        return new Promise(() => undefined);
      }
      case 'plugin:dialog|open':
        return ['/demo/release-2.4.1.tar.gz'];
      case 'plugin:updater|check':
        return null;
      default:
        return null;
    }
  });
};
