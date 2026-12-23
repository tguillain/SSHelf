import type { RemoteEntry } from '../backend';
import type { Connection, Environment } from '../connections/types';

// Made-up servers only: example.com names and documentation addresses.
const server = (name: string, host: string, environment: Environment, user = 'deploy'): Connection => ({
  id: name,
  name,
  user,
  host,
  port: 22,
  environment,
  auth: 'key',
  keyName: 'id_ed25519',
});

export const CONNECTIONS: Connection[] = [
  server('bastion', 'bastion.example.com', 'prod'),
  {
    ...server('web-prod-01', 'web-01.example.com', 'prod'),
    jumpVia: 'bastion',
    tunnels: [
      { id: 'database', kind: 'local', localPort: 5432, remoteHost: 'db-01.example.com', remotePort: 5432 },
      { id: 'proxy', kind: 'socks', localPort: 1080, remoteHost: '', remotePort: 0 },
    ],
  },
  server('web-prod-02', 'web-02.example.com', 'prod'),
  server('db-prod-01', 'db-01.example.com', 'prod'),
  server('cache-prod-01', 'cache-01.example.com', 'prod'),
  server('web-staging-01', 'staging-01.example.com', 'staging'),
  server('web-staging-02', 'staging-02.example.com', 'staging'),
  {
    ...server('api-staging', 'api-staging.example.com', 'staging'),
    tunnels: [{ id: 'metrics', kind: 'local', localPort: 9090, remoteHost: 'localhost', remotePort: 9090 }],
  },
  server('db-staging', 'db-staging.example.com', 'staging'),
  server('git', 'git.example.com', 'perso', 'git'),
  server('nas', '192.0.2.20', 'perso', 'admin'),
  server('vps-lab', '192.0.2.77', 'perso', 'root'),
];

export const PRIVATE_KEYS = ['id_ed25519', 'id_rsa'];

export const CHANGED_KEY = {
  host: 'git.example.com',
  port: 22,
  fingerprint: 'SHA256:exemp1eK3vT9mQxZ0aLr7YwUoB5nHcD2sGfJ8pEiXtA',
  line: 14,
};

export const REMOTE_HOME = '/var/www/app';

const entry = (name: string, date: string, size: number | null, kind: RemoteEntry['kind'] = 'file', isLink = false): RemoteEntry => ({
  name,
  path: `${REMOTE_HOME}/${name}`,
  kind,
  isLink,
  size,
  modified: Date.parse(`${date}T12:00:00Z`) / 1000,
});

export const REMOTE_ENTRIES: RemoteEntry[] = [
  entry('config', '2026-12-03', null, 'dir'),
  entry('current', '2026-12-21', null, 'dir', true),
  entry('releases', '2026-12-21', null, 'dir'),
  entry('shared', '2026-10-14', null, 'dir'),
  entry('app.log', '2026-12-23', 2_516_582),
  entry('deploy.sh', '2026-12-09', 1_843),
  entry('docker-compose.yml', '2026-12-09', 2_150),
  entry('README.md', '2026-09-02', 4_710),
];
