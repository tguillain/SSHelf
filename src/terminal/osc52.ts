const MAX_ENCODED_LENGTH = 1_000_000;

export const textFromOsc52 = (data: string): string | null => {
  const separator = data.indexOf(';');
  if (separator === -1) {
    return null;
  }
  const encoded = data.slice(separator + 1);
  if (encoded === '' || encoded === '?' || encoded.length > MAX_ENCODED_LENGTH) {
    return null;
  }
  try {
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
};
