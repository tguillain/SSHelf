import type { Terminal } from '@xterm/xterm';

// Terminals that look alike share one image of their letters. Emptying it from one terminal leaves
// the others drawing from places that hold other letters: they all have to start again together.
const terminals = new Set<Pick<Terminal, 'clearTextureAtlas'>>();

export const shareGlyphs = (terminal: Pick<Terminal, 'clearTextureAtlas'>) => {
  terminals.add(terminal);
  return () => {
    terminals.delete(terminal);
  };
};

export const redrawGlyphs = () => terminals.forEach((terminal) => terminal.clearTextureAtlas());
