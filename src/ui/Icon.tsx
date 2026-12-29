import type { ReactNode } from 'react';

export type IconName =
  | 'terminal'
  | 'search'
  | 'plus'
  | 'chevron'
  | 'chevronDown'
  | 'upDown'
  | 'server'
  | 'disconnected'
  | 'close'
  | 'sidebar'
  | 'split'
  | 'palette'
  | 'more'
  | 'settings'
  | 'download'
  | 'warning'
  | 'shield'
  | 'trash'
  | 'spinner'
  | 'minimize'
  | 'maximize'
  | 'key'
  | 'edit'
  | 'copy'
  | 'tunnel'
  | 'check'
  | 'folder'
  | 'file'
  | 'up'
  | 'upload'
  | 'snippet'
  | 'broadcast'
  | 'eye'
  | 'record';

const FOLDER = 'M3 7.5a2.5 2.5 0 0 1 2.5-2.5h3.6l2.2 2.3h7.2A2.5 2.5 0 0 1 21 9.8v6.7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z';
const WINDOW = <rect x="3" y="4.5" width="18" height="15" rx="3.5" />;

const PATHS: Record<IconName, ReactNode> = {
  terminal: <path d="M5 6.5l5.5 5.5L5 17.5M13 17.5h6.5" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M20 20l-4.8-4.8" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  chevron: <path d="M9 5.5l6.5 6.5L9 18.5" />,
  chevronDown: <path d="M5.5 9l6.5 6.5L18.5 9" />,
  upDown: <path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4" />,
  disconnected: <path d="M9 7H7.5a5 5 0 0 0 0 10H9M15 7h1.5a5 5 0 0 1 0 10H15M4.5 4.5l15 15" />,
  server: (
    <>
      <rect x="3" y="4.5" width="18" height="6.5" rx="2" />
      <rect x="3" y="13" width="18" height="6.5" rx="2" />
      <path d="M7 7.75h.01M7 16.25h.01" />
    </>
  ),
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  sidebar: (
    <>
      {WINDOW}
      <path d="M9.5 4.5v15" />
    </>
  ),
  split: (
    <>
      {WINDOW}
      <path d="M12 4.5v15" />
    </>
  ),
  palette: (
    <>
      {WINDOW}
      <path d="M3 9.5h18M7 13h6M7 16h9" />
    </>
  ),
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.1" />
      <circle cx="12" cy="12" r="1.1" />
      <circle cx="18.5" cy="12" r="1.1" />
    </>
  ),
  settings: (
    <>
      <path d="M10.21 5.54 L10.48 3.13 L13.52 3.13 L13.79 5.54 L15.30 6.17 L17.20 4.65 L19.35 6.80 L17.83 8.70 L18.46 10.21 L20.87 10.48 L20.87 13.52 L18.46 13.79 L17.83 15.30 L19.35 17.20 L17.20 19.35 L15.30 17.83 L13.79 18.46 L13.52 20.87 L10.48 20.87 L10.21 18.46 L8.70 17.83 L6.80 19.35 L4.65 17.20 L6.17 15.30 L5.54 13.79 L3.13 13.52 L3.13 10.48 L5.54 10.21 L6.17 8.70 L4.65 6.80 L6.80 4.65 L8.70 6.17 Z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  download: <path d="M12 3.5v12M7 10.5l5 5 5-5M4 15.5v2.5a2.5 2.5 0 0 0 2.5 2.5h11A2.5 2.5 0 0 0 20 18v-2.5" />,
  upload: <path d="M12 15.5v-12M7 8.5l5-5 5 5M4 15.5v2.5a2.5 2.5 0 0 0 2.5 2.5h11A2.5 2.5 0 0 0 20 18v-2.5" />,
  warning: (
    <>
      <path d="M12 3.5l9 16.5H3z" />
      <path d="M12 10v4M12 17h.01" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7.5 2.7v5.6c0 4.6-3 8-7.5 9.7-4.5-1.7-7.5-5.1-7.5-9.7V5.7z" />
      <path d="M12 8v5M12 16.2h.01" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M10 11v6M14 11v6" />
      <path d="M6 7l1 13h10l1-13M9 7V4h6v3" />
    </>
  ),
  spinner: <path d="M12 3a9 9 0 1 0 9 9" />,
  minimize: <path d="M5 12h14" />,
  maximize: <rect x="5" y="5" width="14" height="14" rx="1.5" />,
  key: (
    <>
      <circle cx="8" cy="15" r="4" />
      <path d="M10.8 12.2L20 3M16 7l3 3M14 9l2 2" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="12" height="12" rx="2.8" />
      <path d="M5.5 15.5A2 2 0 0 1 3.5 13.5v-7a3 3 0 0 1 3-3h7a2 2 0 0 1 2 2" />
    </>
  ),
  tunnel: <path d="M4 8.5h16M16.5 5l3.5 3.5-3.5 3.5M20 15.5H4M7.5 12L4 15.5 7.5 19" />,
  check: <path d="M5 12.5l5 5 9-10.5" />,
  folder: <path d={FOLDER} />,
  file: <path d="M14 3.5H7.5A2.5 2.5 0 0 0 5 6v12a2.5 2.5 0 0 0 2.5 2.5h9A2.5 2.5 0 0 0 19 18V8.5zM14 3.5v5h5" />,
  up: <path d="M12 19.5v-15M5.5 11L12 4.5l6.5 6.5" />,
  snippet: <path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" />,
  broadcast: (
    <>
      <circle cx="12" cy="12" r="1.4" />
      <path d="M8.6 8.6a4.8 4.8 0 0 0 0 6.8M15.4 8.6a4.8 4.8 0 0 1 0 6.8M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  record: <circle cx="12" cy="12" r="6" />,
};

type IconProps = {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
};

export const Icon = ({ name, size = 16, strokeWidth = 1.7, className }: IconProps) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {PATHS[name]}
  </svg>
);
