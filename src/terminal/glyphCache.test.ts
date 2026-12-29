import { describe, expect, it, vi } from 'vitest';
import { redrawGlyphs, shareGlyphs } from './glyphCache';

describe('letters shared by the terminals', () => {
  it('starts every open terminal again, and no closed one', () => {
    const [first, second, closed] = [vi.fn(), vi.fn(), vi.fn()];
    shareGlyphs({ clearTextureAtlas: first });
    shareGlyphs({ clearTextureAtlas: second });
    shareGlyphs({ clearTextureAtlas: closed })();

    redrawGlyphs();

    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(closed).not.toHaveBeenCalled();
  });
});
