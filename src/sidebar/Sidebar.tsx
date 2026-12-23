import { useState, type RefObject } from 'react';
import { ENVIRONMENT_ORDER } from '../connections/environments';
import type { Connection, Environment } from '../connections/types';
import { useI18n } from '../i18n/useI18n';
import type { SessionStatus } from '../sessions/useSessions';
import type { TunnelDisplayStatus } from '../tunnels/useTunnels';
import { Icon } from '../ui/Icon';
import { anchorBelow, type MenuAnchor } from '../ui/Menu';
import { isMac } from '../ui/platform';
import { ConnectionRow } from './ConnectionRow';

type SidebarProps = {
  connections: Connection[];
  selectedId: string | null;
  menuId: string | null;
  searchRef: RefObject<HTMLInputElement | null>;
  statusOf: (connectionId: string) => SessionStatus | null;
  tunnelStatusOf: (connectionId: string) => TunnelDisplayStatus | null;
  onOpen: (connectionId: string) => void;
  onOpenNew: (connectionId: string) => void;
  onMenu: (connectionId: string, anchor: MenuAnchor) => void;
  onAdd: (anchor: MenuAnchor) => void;
  onHide: () => void;
};

const matches = (connection: Connection, query: string) =>
  `${connection.name} ${connection.user}@${connection.host}`.toLowerCase().includes(query);

export const Sidebar = ({
  connections,
  selectedId,
  menuId,
  searchRef,
  statusOf,
  tunnelStatusOf,
  onOpen,
  onOpenNew,
  onMenu,
  onAdd,
  onHide,
}: SidebarProps) => {
  const { messages } = useI18n();
  const text = messages.sidebar;
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<Environment, boolean>>({ prod: false, staging: false, perso: false });
  const normalizedQuery = query.trim().toLowerCase();
  const namesById = new Map(connections.map((connection) => [connection.id, connection.name]));

  const groups = ENVIRONMENT_ORDER.map((environment) => ({
    environment,
    items: connections.filter(
      (connection) => connection.environment === environment && (!normalizedQuery || matches(connection, normalizedQuery)),
    ),
  })).filter((group) => group.items.length > 0);

  const toggleGroup = (environment: Environment) =>
    setCollapsed((current) => ({ ...current, [environment]: !current[environment] }));

  return (
    <aside className="sidebar" aria-label={text.label}>
      <div className="sidebar__header" data-tauri-drag-region>
        {isMac ? (
          <span className="traffic-space" data-tauri-drag-region />
        ) : (
          <div className="brand" data-tauri-drag-region>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <rect width="24" height="24" rx="5.5" fill="#4FD1A5" />
              <path d="M7 7.5l4.5 4.5L7 16.5M13 16.5h4.5" fill="none" stroke="#0D1117" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span data-tauri-drag-region>SSHelf</span>
          </div>
        )}
        <div className="sidebar__buttons">
          <button type="button" className="icon-button icon-button--large" aria-label={text.add} title={text.add} aria-haspopup="menu" onClick={(event) => onAdd(anchorBelow(event.currentTarget))}>
            <Icon name="plus" size={18} />
          </button>
          <button type="button" className="icon-button icon-button--large" aria-label={text.hide} title={text.hide} onClick={onHide}>
            <Icon name="sidebar" size={18} />
          </button>
        </div>
      </div>

      <label className="search">
        <Icon name="search" size={15} />
        <input
          ref={searchRef}
          type="search"
          className="search__input"
          aria-label={text.searchLabel}
          placeholder={text.searchPlaceholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      <nav className="sidebar__list" aria-label={text.listLabel}>
        {groups.map((group) => {
          const isOpen = Boolean(normalizedQuery) || !collapsed[group.environment];
          return (
            <div className="group" key={group.environment}>
              <button type="button" className="group__header" aria-expanded={isOpen} onClick={() => toggleGroup(group.environment)}>
                <span className="group__name">{messages.environments[group.environment].name}</span>
                <Icon name="chevronDown" size={12} strokeWidth={2.2} className="group__chevron" />
              </button>
              {isOpen &&
                group.items.map((connection) => (
                  <ConnectionRow
                    key={connection.id}
                    connection={connection}
                    status={statusOf(connection.id)}
                    tunnelStatus={tunnelStatusOf(connection.id)}
                    jumpName={connection.jumpVia ? (namesById.get(connection.jumpVia) ?? null) : null}
                    isSelected={connection.id === selectedId}
                    hasMenu={connection.id === menuId}
                    onOpen={() => onOpen(connection.id)}
                    onOpenNew={() => onOpenNew(connection.id)}
                    onMenu={(anchor) => onMenu(connection.id, anchor)}
                  />
                ))}
            </div>
          );
        })}
        {connections.length === 0 && <p className="sidebar__hint">{text.noServers}</p>}
        {connections.length > 0 && groups.length === 0 && <p className="sidebar__hint">{text.noMatch(query)}</p>}
      </nav>
    </aside>
  );
};
