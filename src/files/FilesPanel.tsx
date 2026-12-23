import { open as pickFiles, save as pickDestination } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { sftpCreateDir, sftpDelete, sftpHome, sftpList, sftpRename, type RemoteEntry } from '../backend';
import { useI18n } from '../i18n/useI18n';
import { useSettings } from '../settings/useSettings';
import { restoreFocus } from '../ui/focus';
import { Icon } from '../ui/Icon';
import { anchorBelow, Menu, type MenuAnchor, type MenuItem } from '../ui/Menu';
import { dropPositionScale } from '../ui/platform';
import { baseName, formatModified, formatSize, isValidName, joinLocalPath, joinPath, parentPath } from './paths';
import { TransferList } from './TransferList';
import { EditList } from './EditList';
import { useEdits } from './useEdits';
import { useTransfers } from './useTransfers';

type FilesPanelProps = {
  sessionId: string | null;
  onClose: () => void;
};

type Editing =
  | { kind: 'newFolder'; name: string }
  | { kind: 'rename'; entry: RemoteEntry; name: string }
  | { kind: 'delete'; entry: RemoteEntry }
  | { kind: 'bigEdit'; entry: RemoteEntry };

type PendingUpload = {
  name: string;
  localPath: string;
  existingIsFolder: boolean;
};

const BIG_FILE_BYTES = 5 * 1024 * 1024;

const errorText = (error: unknown) => (typeof error === 'string' ? error : String(error));

const isInside = (element: HTMLElement, x: number, y: number) => {
  const rect = element.getBoundingClientRect();
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
};

export const FilesPanel = ({ sessionId, onClose }: FilesPanelProps) => {
  const { locale, messages } = useI18n();
  const { settings } = useSettings();
  const text = messages.files;
  const [path, setPath] = useState<string | null>(null);
  const [entries, setEntries] = useState<RemoteEntry[]>([]);
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [isBusy, setBusy] = useState(false);
  const [conflicts, setConflicts] = useState<PendingUpload[]>([]);
  const [isDropTarget, setDropTarget] = useState(false);
  const [menu, setMenu] = useState<{ anchor: MenuAnchor; items: MenuItem[] } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const panelRef = useRef<HTMLElement>(null);
  const pathRef = useRef<string | null>(null);
  const entriesRef = useRef<RemoteEntry[]>([]);

  const load = useCallback(
    async (target: string) => {
      if (!sessionId) {
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const listed = await sftpList(sessionId, target);
        pathRef.current = target;
        entriesRef.current = listed;
        setPath(target);
        setEntries(listed);
        setSelected(null);
        setEditing(null);
      } catch (raw) {
        setError(text.failed(errorText(raw)));
      } finally {
        setLoading(false);
      }
    },
    [sessionId, text],
  );

  useEffect(() => {
    if (!sessionId) {
      setPath(null);
      setEntries([]);
      return;
    }
    let isCurrent = true;
    sftpHome(sessionId)
      .then((home) => {
        if (isCurrent) {
          void load(home);
        }
      })
      .catch((raw: unknown) => {
        if (isCurrent) {
          setError(text.failed(errorText(raw)));
        }
      });
    return () => {
      isCurrent = false;
    };
  }, [sessionId, load, text]);

  const edits = useEdits(sessionId);

  // What had the focus when an inline form or confirmation opened, to give it back on close.
  const inlineOrigin = useRef<HTMLElement | null>(null);
  const openInline = (next: NonNullable<typeof editing>) => {
    inlineOrigin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditing(next);
  };

  useEffect(() => {
    if (!editing && inlineOrigin.current) {
      // A row's buttons are drawn again once its confirmation is gone.
      const origin = inlineOrigin.current.isConnected
        ? inlineOrigin.current
        : panelRef.current?.querySelector<HTMLElement>('.files__actions [aria-haspopup="menu"]') ?? null;
      restoreFocus(origin, document.activeElement, document.body);
      inlineOrigin.current = null;
    }
  }, [editing]);

  const startEdit = (entry: RemoteEntry) => {
    if ((entry.size ?? 0) > BIG_FILE_BYTES && editing?.kind !== 'bigEdit') {
      openInline({ kind: 'bigEdit', entry });
      return;
    }
    setEditing(null);
    void edits.open(entry.name, entry.path, settings.editorApp);
  };

  const transfers = useTransfers(sessionId, () => {
    if (pathRef.current) {
      void load(pathRef.current);
    }
  });
  const { upload } = transfers;

  const requestUpload = useCallback(
    (localPaths: string[]) => {
      const folder = pathRef.current;
      if (!folder) {
        return;
      }
      const existing = new Map(entriesRef.current.map((entry) => [entry.name, entry]));
      const pending = localPaths.map((localPath) => {
        const name = baseName(localPath);
        return { name, localPath, existingIsFolder: existing.get(name)?.kind === 'dir' };
      });
      upload(
        pending
          .filter((item) => !existing.has(item.name))
          .map(({ name, localPath }) => ({ name, localPath, remotePath: joinPath(folder, name), replace: false })),
      );
      setConflicts((current) => [...current, ...pending.filter((item) => existing.has(item.name))]);
    },
    [upload],
  );

  const resolveConflict = (replace: boolean) => {
    const [conflict, ...rest] = conflicts;
    setConflicts(rest);
    if (conflict && replace && pathRef.current) {
      upload([
        { name: conflict.name, localPath: conflict.localPath, remotePath: joinPath(pathRef.current, conflict.name), replace: true },
      ]);
    }
  };

  useEffect(() => {
    if (!sessionId) {
      return;
    }
    let stop: (() => void) | null = null;
    let isActive = true;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        const panel = panelRef.current;
        if (!panel || panel.offsetParent === null) {
          return;
        }
        const payload = event.payload;
        if (payload.type === 'leave') {
          setDropTarget(false);
          return;
        }
        const scale = dropPositionScale();
        const inside = isInside(panel, payload.position.x / scale, payload.position.y / scale);
        if (payload.type === 'drop') {
          setDropTarget(false);
          if (inside) {
            requestUpload(payload.paths);
          }
          return;
        }
        setDropTarget(inside);
      })
      .then((unlisten) => {
        if (isActive) {
          stop = unlisten;
        } else {
          unlisten();
        }
      })
      .catch((error: unknown) => console.warn('Drag and drop unavailable', error));
    return () => {
      isActive = false;
      stop?.();
    };
  }, [sessionId, requestUpload]);

  const chooseUploads = async (directory: boolean) => {
    const picked = await pickFiles({ multiple: true, directory, title: directory ? text.uploadFolder : text.upload });
    if (picked) {
      requestUpload(Array.isArray(picked) ? picked : [picked]);
    }
  };

  const startDownload = async (entry: RemoteEntry) => {
    if (entry.kind === 'dir') {
      const parent = await pickFiles({ directory: true, multiple: false, title: text.downloadFolderTitle });
      if (typeof parent === 'string') {
        void transfers.download(entry.name, entry.path, joinLocalPath(parent, entry.name), true);
      }
      return;
    }
    const destination = await pickDestination({ defaultPath: entry.name, title: text.download });
    if (destination) {
      void transfers.download(entry.name, entry.path, destination, false);
    }
  };

  const run = async (action: () => Promise<void>) => {
    if (!path) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await action();
      await load(path);
    } catch (raw) {
      setError(text.failed(errorText(raw)));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitEdit = (event: FormEvent) => {
    event.preventDefault();
    if (!editing || !sessionId || !path || editing.kind === 'delete' || editing.kind === 'bigEdit') {
      return;
    }
    const name = editing.name.trim();
    if (!isValidName(name)) {
      setError(text.invalidName);
      return;
    }
    if (editing.kind === 'newFolder') {
      void run(() => sftpCreateDir(sessionId, joinPath(path, name)));
    } else if (name !== editing.entry.name) {
      void run(() => sftpRename(sessionId, editing.entry.path, joinPath(path, name)));
    } else {
      setEditing(null);
    }
  };

  const handleEditKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setEditing(null);
    }
  };

  const open = (entry: RemoteEntry) => {
    if (entry.kind === 'dir') {
      void load(entry.path);
    } else if (entry.kind === 'file') {
      void startDownload(entry);
    }
  };

  const visible = showHidden ? entries : entries.filter((entry) => !entry.name.startsWith('.'));
  const isReady = sessionId !== null && path !== null;

  return (
    <aside className={`files${isDropTarget ? ' files--drop' : ''}`} aria-label={text.title} ref={panelRef}>
      <div className="files__toolbar">
        <button
          type="button"
          className="icon-button"
          aria-label={text.parent}
          title={text.parent}
          disabled={!isReady || path === '/'}
          onClick={() => path && void load(parentPath(path))}
        >
          <Icon name="up" size={16} />
        </button>
        <span className="files__path mono" title={path ?? undefined}>
          {path ?? ''}
        </span>
        {isLoading && <Icon name="spinner" size={14} strokeWidth={2.4} className="spin" />}
        <button type="button" className="icon-button" aria-label={text.upload} title={text.upload} disabled={!isReady} onClick={() => void chooseUploads(false)}>
          <Icon name="upload" size={16} />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={text.more}
          title={text.more}
          aria-haspopup="menu"
          onClick={(event) =>
            setMenu({
              anchor: anchorBelow(event.currentTarget),
              items: [
                ...(isReady
                  ? ([
                      { kind: 'action', label: text.refresh, onSelect: () => path && void load(path) },
                      { kind: 'action', label: text.newFolder, onSelect: () => openInline({ kind: 'newFolder', name: '' }) },
                      { kind: 'action', label: text.uploadFolder, onSelect: () => void chooseUploads(true) },
                    ] satisfies MenuItem[])
                  : []),
                { kind: 'action', label: showHidden ? text.hideHidden : text.showHidden, onSelect: () => setShowHidden((shown) => !shown) },
              ],
            })
          }
        >
          <Icon name="more" size={16} />
        </button>
        <button type="button" className="icon-button" aria-label={text.close} title={text.close} onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </div>

      {error && (
        <p className="files__error" role="alert">
          {error}
        </p>
      )}

      {conflicts.length > 0 && (
        <div className="files__confirm files__confirm--top" role="alertdialog" aria-label={text.conflict(conflicts[0].name)}>
          <p>{conflicts[0].existingIsFolder ? text.conflictFolder(conflicts[0].name) : text.conflict(conflicts[0].name)}</p>
          <div className="files__actions">
            <button type="button" className="button button--secondary button--small" onClick={() => resolveConflict(true)}>
              {conflicts[0].existingIsFolder ? text.merge : text.replace}
            </button>
            <button type="button" className="button button--secondary button--small" autoFocus onClick={() => resolveConflict(false)}>
              {text.skip}
            </button>
          </div>
        </div>
      )}

      {editing?.kind === 'newFolder' && (
        <form className="files__edit" onSubmit={handleSubmitEdit} onKeyDown={handleEditKey}>
          <input
            className="input mono"
            autoFocus
            aria-label={text.newFolderPlaceholder}
            placeholder={text.newFolderPlaceholder}
            value={editing.name}
            onChange={(event) => setEditing({ kind: 'newFolder', name: event.target.value })}
          />
          <button type="submit" className="button button--primary button--small" disabled={isBusy}>
            {text.create}
          </button>
          <button type="button" className="button button--secondary button--small" onClick={() => setEditing(null)}>
            {text.cancel}
          </button>
        </form>
      )}

      <div className="files__list" role="listbox" aria-label={path ? text.listLabel(path) : text.title}>
        {!sessionId && <p className="files__hint">{text.notConnected}</p>}
        {sessionId && !path && !error && <p className="files__hint">{text.loading}</p>}
        {isReady && visible.length === 0 && !isLoading && <p className="files__hint">{text.empty}</p>}
        {visible.map((entry) => {
          const isSelected = entry.path === selected;
          const isRenaming = editing?.kind === 'rename' && editing.entry.path === entry.path;
          return (
            <div key={entry.path} className="files__item">
              {isRenaming ? (
                <form className="files__edit files__edit--inline" onSubmit={handleSubmitEdit} onKeyDown={handleEditKey}>
                  <input
                    className="input mono"
                    autoFocus
                    aria-label={text.renameLabel(entry.name)}
                    value={editing.name}
                    onChange={(event) => setEditing({ kind: 'rename', entry, name: event.target.value })}
                    onFocus={(event) => event.target.select()}
                  />
                  <button type="submit" className="button button--primary button--small" disabled={isBusy}>
                    {text.save}
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`files__row${isSelected ? ' files__row--selected' : ''}`}
                  onClick={() => setSelected(entry.path)}
                  onDoubleClick={() => open(entry)}
                  onKeyDown={(event) => event.key === 'Enter' && open(entry)}
                >
                  <Icon
                    name={entry.kind === 'dir' ? 'folder' : 'file'}
                    size={16}
                    className={entry.kind === 'dir' ? 'files__icon files__icon--dir' : 'files__icon'}
                  />
                  <span className="files__name">
                    {entry.name}
                    {entry.isLink && <span className="files__link"> → {text.link}</span>}
                  </span>
                  <span className="files__meta">
                    {entry.kind === 'file' && entry.size !== null ? formatSize(entry.size, locale) : ''}
                  </span>
                  <span className="files__meta files__date">
                    {entry.modified ? formatModified(entry.modified, locale) : ''}
                  </span>
                </button>
              )}
              {isSelected && !isRenaming && editing?.kind !== 'delete' && editing?.kind !== 'bigEdit' && (
                <div className="files__actions">
                  {entry.kind === 'file' && (
                    <button type="button" className="button button--secondary button--small" onClick={() => startEdit(entry)}>
                      {text.edit}
                    </button>
                  )}
                  {entry.kind !== 'other' && (
                    <button type="button" className="button button--secondary button--small" onClick={() => void startDownload(entry)}>
                      {text.download}
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={text.rowMore}
                    title={text.rowMore}
                    aria-haspopup="menu"
                    onClick={(event) =>
                      setMenu({
                        anchor: anchorBelow(event.currentTarget),
                        items: [
                          { kind: 'action', label: text.rename, onSelect: () => openInline({ kind: 'rename', entry, name: entry.name }) },
                          { kind: 'action', label: text.delete, onSelect: () => openInline({ kind: 'delete', entry }) },
                        ],
                      })
                    }
                  >
                    <Icon name="more" size={16} />
                  </button>
                </div>
              )}
              {editing?.kind === 'bigEdit' && editing.entry.path === entry.path && (
                <div className="files__confirm files__confirm--top" role="alertdialog" aria-label={text.edit} onKeyDown={handleEditKey}>
                  <p>{text.bigFile(entry.name, formatSize(entry.size ?? 0, locale))}</p>
                  <div className="files__actions">
                    <button type="button" className="button button--secondary button--small" onClick={() => startEdit(entry)}>
                      {text.openAnyway}
                    </button>
                    <button type="button" className="button button--secondary button--small" autoFocus onClick={() => setEditing(null)}>
                      {text.cancel}
                    </button>
                  </div>
                </div>
              )}
              {editing?.kind === 'delete' && editing.entry.path === entry.path && (
                <div className="files__confirm" role="alertdialog" aria-label={text.delete} onKeyDown={handleEditKey}>
                  <p>
                    {entry.kind === 'dir' ? text.confirmDeleteFolder(entry.name) : text.confirmDeleteFile(entry.name)}
                  </p>
                  <div className="files__actions">
                    <button
                      type="button"
                      className="button button--danger button--small"
                      disabled={isBusy}
                      onClick={() =>
                        sessionId && void run(() => sftpDelete(sessionId, entry.path, entry.kind === 'dir' && !entry.isLink))
                      }
                    >
                      {text.confirmDelete}
                    </button>
                    <button type="button" className="button button--secondary button--small" autoFocus onClick={() => setEditing(null)}>
                      {text.cancel}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {isDropTarget && path && <div className="files__drop">{text.dropHere(path)}</div>}
      </div>
      <EditList edits={edits.edits} onResolve={edits.resolve} onStop={edits.stop} />
      <TransferList transfers={transfers.transfers} onCancel={transfers.cancel} onClearFinished={transfers.clearFinished} />
      {menu && <Menu label={text.title} items={menu.items} anchor={menu.anchor} onClose={closeMenu} />}
    </aside>
  );
};
