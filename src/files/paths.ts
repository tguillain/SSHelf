import type { Locale } from '../i18n/types';

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
const STEP = 1024;

export const joinPath = (parent: string, name: string) => (parent.endsWith('/') ? `${parent}${name}` : `${parent}/${name}`);

export const parentPath = (path: string) => {
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const index = trimmed.lastIndexOf('/');
  return index <= 0 ? '/' : trimmed.slice(0, index);
};

export const isValidName = (name: string) => name !== '' && name !== '.' && name !== '..' && !name.includes('/');

export const formatSize = (bytes: number) => {
  let value = bytes;
  let unit = 0;
  while (value >= STEP && unit < UNITS.length - 1) {
    value /= STEP;
    unit += 1;
  }
  const rounded = unit === 0 || value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${UNITS[unit]}`;
};

export const formatModified = (seconds: number, locale: Locale) =>
  new Date(seconds * 1000).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

export const baseName = (localPath: string) => localPath.split(/[\\/]/).filter(Boolean).pop() ?? localPath;

export const joinLocalPath = (parent: string, name: string) => {
  const separator = parent.includes('\\') && !parent.includes('/') ? '\\' : '/';
  return parent.endsWith(separator) ? `${parent}${name}` : `${parent}${separator}${name}`;
};
