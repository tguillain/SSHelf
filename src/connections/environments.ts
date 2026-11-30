import type { Messages } from '../i18n/types';
import type { AuthMethod, Connection, Environment } from './types';

export const ENVIRONMENT_COLORS: Record<Environment, string> = {
  prod: 'var(--env-prod)',
  staging: 'var(--env-staging)',
  perso: 'var(--env-perso)',
};

export const ENVIRONMENT_TINTS: Record<Environment, string> = {
  prod: 'var(--env-prod-tint)',
  staging: 'var(--env-staging-tint)',
  perso: 'var(--env-perso-tint)',
};

export const ENVIRONMENT_ORDER: Environment[] = ['prod', 'staging', 'perso'];

export const AUTH_METHOD_ORDER: AuthMethod[] = ['key', 'password', 'agent'];

export const describeAuth = (connection: Connection, messages: Messages) => {
  if (connection.auth === 'password') {
    return messages.auth.password;
  }
  if (connection.auth === 'agent') {
    return messages.auth.agent;
  }
  return messages.auth.key(connection.keyName);
};

export const formatAddress = (connection: Connection) =>
  `${connection.user}@${connection.host}${connection.port === 22 ? '' : `:${connection.port}`}`;
