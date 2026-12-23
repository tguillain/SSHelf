import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { runMenuAction } from './focus';
import { currentFocus, mountLayer } from './layerDom';

export type MenuItem =
  | { kind: 'action'; label: string; hint?: string; onSelect: () => void }
  | { kind: 'separator' };

export type MenuAnchor = { x: number; y: number };

type MenuProps = {
  label: string;
  items: MenuItem[];
  anchor: MenuAnchor;
  onClose: () => void;
};

const EDGE = 8;

export const anchorBelow = (element: Element): MenuAnchor => {
  const rect = element.getBoundingClientRect();
  return { x: rect.left, y: rect.bottom + 4 };
};

export const Menu = ({ label, items, anchor, onClose }: MenuProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(anchor);
  const [opener] = useState(currentFocus);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Closing without choosing anything, or before the chosen action takes the focus.
  const run = (action: () => void) => runMenuAction(opener, onCloseRef.current, action);
  const dismiss = () => run(() => undefined);
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  // The menu stays inside the window, whatever its size: it moves left, then above the anchor.
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) {
      return;
    }
    const { offsetWidth: width, offsetHeight: height } = menu;
    const x = Math.max(EDGE, Math.min(anchor.x, window.innerWidth - width - EDGE));
    const fitsBelow = anchor.y + height <= window.innerHeight - EDGE;
    const y = fitsBelow ? anchor.y : Math.max(EDGE, Math.min(anchor.y - height, window.innerHeight - height - EDGE));
    setPosition({ x, y });
  }, [anchor]);

  useEffect(() => {
    if (!ref.current) {
      return;
    }
    const { unmount } = mountLayer({ kind: 'menu', dismiss: () => dismissRef.current() }, ref.current, opener);
    ref.current.focus();
    const handlePointer = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) {
        onCloseRef.current();
      }
    };
    const handleResize = () => dismissRef.current();
    // Captured: the window-drag script stops a press on the title bar before it bubbles.
    window.addEventListener('mousedown', handlePointer, true);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('mousedown', handlePointer, true);
      unmount();
      window.removeEventListener('resize', handleResize);
    };
  }, [opener]);

  const buttons = () => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

  const handleKeyDown = (event: KeyboardEvent) => {
    const all = buttons();
    const current = all.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (index: number) => all[(index + all.length) % all.length]?.focus();
    if (event.key === 'ArrowDown') {
      focusAt(current + 1);
    } else if (event.key === 'ArrowUp') {
      focusAt(current < 0 ? -1 : current - 1);
    } else if (event.key === 'Home') {
      focusAt(0);
    } else if (event.key === 'End') {
      focusAt(-1);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      dismiss();
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={ref}
      className="menu"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      style={{ left: position.x, top: position.y }}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item, index) =>
        item.kind === 'separator' ? (
          <div key={index} className="menu__separator" role="separator" />
        ) : (
          <button
            key={index}
            type="button"
            role="menuitem"
            className="menu__item"
            onMouseEnter={(event) => event.currentTarget.focus()}
            onClick={() => run(item.onSelect)}
          >
            <span className="menu__label">{item.label}</span>
            {item.hint && <span className="menu__hint">{item.hint}</span>}
          </button>
        ),
      )}
    </div>
  );
};
