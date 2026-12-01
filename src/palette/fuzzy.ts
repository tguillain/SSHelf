export type Match = {
  score: number;
  indices: number[];
};

const WORD_START_BONUS = 8;
const CONSECUTIVE_BONUS = 5;
const PREFIX_BONUS = 12;
const GAP_PENALTY = 1;

const isWordStart = (text: string, index: number) => index === 0 || /[\s@._\-/:]/.test(text[index - 1]);

export const fuzzyMatch = (query: string, text: string): Match | null => {
  const needle = query.trim().toLowerCase();
  if (needle === '') {
    return { score: 0, indices: [] };
  }
  const haystack = text.toLowerCase();
  const indices: number[] = [];
  let score = 0;
  let from = 0;
  for (const character of needle) {
    if (character === ' ') {
      continue;
    }
    let found = -1;
    for (let index = from; index < haystack.length; index += 1) {
      if (haystack[index] === character && (found === -1 || isWordStart(text, index))) {
        if (found === -1) {
          found = index;
        }
        if (isWordStart(text, index) && (indices.length === 0 || index !== indices[indices.length - 1] + 1)) {
          found = index;
          break;
        }
        if (indices.length > 0 && index === indices[indices.length - 1] + 1) {
          found = index;
          break;
        }
      }
    }
    if (found === -1) {
      return null;
    }
    const previous = indices[indices.length - 1];
    if (previous !== undefined && found === previous + 1) {
      score += CONSECUTIVE_BONUS;
    } else if (previous !== undefined) {
      score -= Math.min(found - previous - 1, 10) * GAP_PENALTY;
    }
    if (isWordStart(text, found)) {
      score += WORD_START_BONUS;
    }
    indices.push(found);
    from = found + 1;
  }
  if (indices[0] === 0) {
    score += PREFIX_BONUS;
  }
  return { score, indices };
};
