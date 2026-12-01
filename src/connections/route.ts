import type { Connection } from './types';

export type RouteResult =
  | { ok: true; route: Connection[] }
  | { ok: false; problem: 'missing'; name: string }
  | { ok: false; problem: 'loop'; name: string };

export const resolveRoute = (connection: Connection, connectionsById: Map<string, Connection>): RouteResult => {
  const route: Connection[] = [];
  const seen = new Set([connection.id]);
  let current = connection;
  while (current.jumpVia) {
    const hop = connectionsById.get(current.jumpVia);
    if (!hop) {
      return { ok: false, problem: 'missing', name: current.name };
    }
    if (seen.has(hop.id)) {
      return { ok: false, problem: 'loop', name: hop.name };
    }
    seen.add(hop.id);
    route.unshift(hop);
    current = hop;
  }
  return { ok: true, route };
};

export const canJumpThrough = (
  connectionId: string,
  candidate: Connection,
  connectionsById: Map<string, Connection>,
): boolean => {
  if (candidate.id === connectionId) {
    return false;
  }
  const result = resolveRoute(candidate, connectionsById);
  return result.ok && !result.route.some((hop) => hop.id === connectionId);
};
