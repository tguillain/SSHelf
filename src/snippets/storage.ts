import type { Snippet } from './types';

const STORAGE_KEY = 'sshelf.snippets';

const isSnippet = (value: unknown): value is Snippet => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { id, name, command } = value as Record<string, unknown>;
  return typeof id === 'string' && typeof name === 'string' && typeof command === 'string';
};

export const parseSnippets = (raw: string | null): Snippet[] => {
  try {
    const stored: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(stored) ? stored.filter(isSnippet) : [];
  } catch {
    return [];
  }
};

export const readSnippets = (): Snippet[] => {
  try {
    return parseSnippets(localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
};

export const storeSnippets = (snippets: Snippet[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snippets));
  } catch {
    return;
  }
};

export const cleanCommand = (command: string) => command.replace(/\s+$/, '');

export const withSnippet = (snippets: Snippet[], snippet: Snippet): Snippet[] => {
  const cleaned = { ...snippet, name: snippet.name.trim(), command: cleanCommand(snippet.command) };
  return snippets.some((candidate) => candidate.id === snippet.id)
    ? snippets.map((candidate) => (candidate.id === snippet.id ? cleaned : candidate))
    : [...snippets, cleaned];
};
