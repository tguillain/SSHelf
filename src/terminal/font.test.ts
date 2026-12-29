import { describe, expect, it } from 'vitest';
import { loadTerminalFont } from './font';

describe('loadTerminalFont', () => {
  it('waits for both weights', async () => {
    const asked: string[] = [];
    await loadTerminalFont({ load: async (font) => void asked.push(font) });
    expect(asked).toHaveLength(2);
  });

  it('never blocks on a font that does not arrive or fails', async () => {
    await loadTerminalFont({ load: () => new Promise(() => undefined) }, 5);
    await loadTerminalFont({ load: () => Promise.reject(new Error('missing')) });
  });
});
