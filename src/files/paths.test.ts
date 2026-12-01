import { describe, expect, it } from 'vitest';
import { baseName, formatSize, isValidName, joinLocalPath, joinPath, parentPath } from './paths';

describe('remote paths', () => {
  it('joins a folder and a name with exactly one slash', () => {
    expect(joinPath('/home/thomas', 'app')).toBe('/home/thomas/app');
    expect(joinPath('/home/thomas/', 'app')).toBe('/home/thomas/app');
    expect(joinPath('/', 'etc')).toBe('/etc');
  });

  it('goes up one folder and stops at the root', () => {
    expect(parentPath('/home/thomas/app')).toBe('/home/thomas');
    expect(parentPath('/home/thomas/app/')).toBe('/home/thomas');
    expect(parentPath('/home')).toBe('/');
    expect(parentPath('/')).toBe('/');
  });

  it('accepts ordinary names and refuses empty, dot and slash names', () => {
    expect(isValidName('notes.txt')).toBe(true);
    expect(isValidName('.env')).toBe(true);
    expect(isValidName('my folder')).toBe(true);
    for (const name of ['', '.', '..', 'a/b', '/']) {
      expect(isValidName(name)).toBe(false);
    }
  });
});

describe('local paths', () => {
  it('takes the last part of macOS, Linux and Windows paths', () => {
    expect(baseName('/Users/me/Downloads/site')).toBe('site');
    expect(baseName('/Users/me/Downloads/site/')).toBe('site');
    expect(baseName('C:\\Users\\me\\Documents\\report.pdf')).toBe('report.pdf');
  });

  it('joins with the separator the folder already uses', () => {
    expect(joinLocalPath('/Users/me/Downloads', 'site')).toBe('/Users/me/Downloads/site');
    expect(joinLocalPath('/Users/me/Downloads/', 'site')).toBe('/Users/me/Downloads/site');
    expect(joinLocalPath('C:\\Users\\me', 'site')).toBe('C:\\Users\\me\\site');
    expect(joinLocalPath('C:\\Users\\me\\', 'site')).toBe('C:\\Users\\me\\site');
  });
});

describe('file sizes', () => {
  it('rounds to a readable unit', () => {
    expect(formatSize(0)).toBe('0 B');
    expect(formatSize(1023)).toBe('1023 B');
    expect(formatSize(1024)).toBe('1 KB');
    expect(formatSize(2150)).toBe('2.1 KB');
    expect(formatSize(52_428_800)).toBe('50 MB');
    expect(formatSize(1.5 * 1024 ** 3)).toBe('1.5 GB');
  });
});
