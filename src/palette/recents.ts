const STORAGE_KEY = 'sshelf.paletteRecents';
const MAX_RECENTS = 6;

export const readRecents = (): string[] => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string').slice(0, MAX_RECENTS) : [];
  } catch {
    return [];
  }
};

export const rememberRecent = (recents: string[], id: string): string[] => {
  const next = [id, ...recents.filter((existing) => existing !== id)].slice(0, MAX_RECENTS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    return next;
  }
  return next;
};
