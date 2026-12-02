const ESC = '\x1b';

const REPLY_PATTERNS = [
  new RegExp(`^${ESC}\\[[?>=]?[\\d;]*c$`),
  new RegExp(`^${ESC}\\[\\d+;\\d+R$`),
  new RegExp(`^${ESC}\\[\\d*n$`),
  new RegExp(`^${ESC}\\[[IO]$`),
  new RegExp(`^${ESC}\\[\\??[\\d;]*\\$y$`),
  new RegExp(`^${ESC}\\][^\\x07${ESC}]*(\\x07|${ESC}\\\\)$`),
  new RegExp(`^${ESC}P[\\s\\S]*${ESC}\\\\$`),
];

/**
 * True for data the terminal sends by itself (answers to the remote program's
 * queries, focus reports), as opposed to what the user typed. Those answers only
 * make sense for the tab that was asked, so they must not be broadcast.
 */
export const isTerminalReply = (data: string) => REPLY_PATTERNS.some((pattern) => pattern.test(data));
