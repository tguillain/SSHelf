import type { HopSecret } from '../backend';

export const withSecret = (secrets: HopSecret[], secret: HopSecret): HopSecret[] => [
  ...secrets.filter((existing) => existing.connectionId !== secret.connectionId),
  secret,
];
