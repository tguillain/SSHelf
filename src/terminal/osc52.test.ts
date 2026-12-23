import { describe, expect, it } from 'vitest';
import { textFromOsc52 } from './osc52';

const encode = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));

describe('textFromOsc52', () => {
  it('decodes text sent to the clipboard', () => {
    expect(textFromOsc52(`c;${encode('https://example.com/a?b=c&d=e')}`)).toBe('https://example.com/a?b=c&d=e');
  });

  it('accepts an empty or multi-letter selection target', () => {
    expect(textFromOsc52(`;${encode('hi')}`)).toBe('hi');
    expect(textFromOsc52(`pc;${encode('hi')}`)).toBe('hi');
  });

  it('decodes UTF-8', () => {
    expect(textFromOsc52(`c;${encode('café ✓')}`)).toBe('café ✓');
  });

  it('never answers a request to read the clipboard', () => {
    expect(textFromOsc52('c;?')).toBeNull();
  });

  it('ignores malformed or empty payloads', () => {
    expect(textFromOsc52('c;')).toBeNull();
    expect(textFromOsc52('nosemicolon')).toBeNull();
    expect(textFromOsc52('c;***')).toBeNull();
    expect(textFromOsc52(`c;${btoa('\xff\xfe')}`)).toBeNull();
  });

  it('ignores oversized payloads', () => {
    expect(textFromOsc52(`c;${'A'.repeat(1_000_004)}`)).toBeNull();
  });
});
