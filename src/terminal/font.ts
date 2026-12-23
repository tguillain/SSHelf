const WEIGHTS = ['400', '700'];
const FONT_TIMEOUT_MS = 1500;

type FontLoader = { load: (font: string) => Promise<unknown> };

export const terminalFont = (fonts: FontLoader) =>
  Promise.all(WEIGHTS.map((weight) => fonts.load(`${weight} 13px "JetBrains Mono"`)));

/** Resolves once the terminal's web font is ready, or after a while so that nothing ever waits on it. */
export const loadTerminalFont = (fonts: FontLoader, timeoutMs = FONT_TIMEOUT_MS): Promise<void> => {
  const expired = new Promise<void>((resolve) => setTimeout(resolve, timeoutMs));
  return Promise.race([terminalFont(fonts), expired]).then(
    () => undefined,
    () => undefined,
  );
};
