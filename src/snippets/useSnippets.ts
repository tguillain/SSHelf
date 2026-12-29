import { useCallback, useState } from 'react';
import { announce, useShared } from '../sharedState';
import { readSnippets, storeSnippets, withSnippet } from './storage';
import type { Snippet } from './types';

export const useSnippets = () => {
  const [snippets, setSnippets] = useState<Snippet[]>(readSnippets);

  useShared<Snippet[]>('snippets', setSnippets);

  const change = useCallback((update: (current: Snippet[]) => Snippet[]) => {
    setSnippets((current) => {
      const next = update(current);
      storeSnippets(next);
      announce('snippets', next);
      return next;
    });
  }, []);

  const save = useCallback((snippet: Snippet) => change((current) => withSnippet(current, snippet)), [change]);

  const remove = useCallback(
    (snippetId: string) => change((current) => current.filter((snippet) => snippet.id !== snippetId)),
    [change],
  );

  const addMany = useCallback((added: Snippet[]) => change((current) => [...current, ...added]), [change]);

  return { snippets, save, remove, addMany };
};
