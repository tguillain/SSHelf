import type { Connection } from '../connections/types';

export type BufferLine = {
  isWrapped: boolean;
  translateToString: (trimRight: boolean) => string;
};

export type BufferLike = {
  length: number;
  getLine: (index: number) => BufferLine | undefined;
};

const pad = (value: number) => String(value).padStart(2, '0');

const day = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Every line of the scrollback, with lines the terminal wrapped joined back together. */
export const scrollbackLines = (buffer: BufferLike): string[] => {
  const lines: string[] = [];
  for (let index = 0; index < buffer.length; index += 1) {
    const line = buffer.getLine(index);
    if (!line) {
      continue;
    }
    const text = line.translateToString(true);
    if (line.isWrapped && lines.length > 0) {
      lines[lines.length - 1] += text;
    } else {
      lines.push(text);
    }
  }
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  return lines.map((line) => line.replace(/\s+$/, ''));
};

export const outputHeader = (label: string, connection: Connection, date: Date) =>
  `# SSHelf · ${label} (${connection.user}@${connection.host}) · ${day(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}\n\n`;

export const outputFileName = (label: string, date: Date) => {
  const safe = label.replace(/[\\/:*?"<>|]/g, '-').trim() || 'session';
  return `${safe} ${day(date)} ${pad(date.getHours())}-${pad(date.getMinutes())}.txt`;
};

export const formatElapsed = (milliseconds: number) => {
  const seconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const clock = `${pad(minutes % 60)}:${pad(seconds % 60)}`;
  return hours > 0 ? `${hours}:${clock}` : clock;
};
