import { describe, expect, it } from 'vitest';
import { en } from './en';
import { fr } from './fr';

type Tree = { [key: string]: unknown };

const leaves = (tree: Tree, prefix = ''): [string, unknown][] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null ? leaves(value as Tree, `${prefix}${key}.`) : [[`${prefix}${key}`, value]],
  );

const sample = (value: unknown) =>
  typeof value === 'function' ? (value as (...args: unknown[]) => unknown)('x', 'y', 'z') : value;

describe('translations', () => {
  it('has the same keys in English and French', () => {
    expect(leaves(fr as unknown as Tree).map(([key]) => key)).toEqual(leaves(en as unknown as Tree).map(([key]) => key));
  });

  it.each([
    ['English', en],
    ['French', fr],
  ])('has no empty text in %s', (_language, messages) => {
    const empty = leaves(messages as unknown as Tree)
      .filter(([, value]) => {
        const text = sample(value);
        return typeof text !== 'string' || text.trim() === '';
      })
      .map(([key]) => key);
    expect(empty).toEqual([]);
  });
});
