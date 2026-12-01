import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { modifierKey } from '../ui/platform';
import { rankCommands, type Command, type CommandGroup, type RankedCommand } from './commands';
import { readRecents, rememberRecent } from './recents';

type CommandPaletteProps = {
  commands: Command[];
  groupLabels?: Partial<Record<CommandGroup, string>>;
  onClose: () => void;
};

const highlight = (title: string, indices: number[]): ReactNode => {
  if (indices.length === 0) {
    return title;
  }
  const marked = new Set(indices);
  return [...title].map((character, index) =>
    marked.has(index) ? (
      <mark key={index} className="palette__mark">
        {character}
      </mark>
    ) : (
      character
    ),
  );
};

export const CommandPalette = ({ commands, groupLabels, onClose }: CommandPaletteProps) => {
  const { messages } = useI18n();
  const text = messages.palette;
  const [query, setQuery] = useState('');
  const [recents, setRecents] = useState(readRecents);
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const sections = useMemo(() => rankCommands(commands, query, recents), [commands, query, recents]);
  const flat = useMemo(() => sections.flatMap((section) => section.items), [sections]);
  const active: RankedCommand | undefined = flat[Math.min(activeIndex, flat.length - 1)];

  useEffect(() => setActiveIndex(0), [query]);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const run = (item: RankedCommand | undefined, alternate: boolean) => {
    if (!item) {
      return;
    }
    setRecents((current) => rememberRecent(current, item.command.id));
    onClose();
    const action = alternate && item.command.runAlternate ? item.command.runAlternate : item.command.run;
    window.setTimeout(action, 0);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (flat.length === 0 ? 0 : (index + 1) % flat.length));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (flat.length === 0 ? 0 : (index - 1 + flat.length) % flat.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      run(active, event.metaKey || event.ctrlKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  const labelOf = (key: CommandGroup | 'recent') => (key === 'recent' ? undefined : groupLabels?.[key]) ?? text.groups[key];
  const alternateHint = active?.command.runAlternate
    ? active.command.alternateHint ?? text.hintNewTab
    : null;

  let position = -1;

  return (
    <div className="overlay palette__overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={text.label} onKeyDown={handleKeyDown}>
        <div className="palette__search">
          <Icon name="search" size={16} />
          <input
            className="palette__input"
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-results"
            aria-activedescendant={active ? `palette-${active.command.id}` : undefined}
            aria-label={text.label}
            placeholder={text.placeholder}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <kbd className="palette__key">esc</kbd>
        </div>
        <div className="palette__results" id="palette-results" role="listbox" aria-label={text.label} ref={listRef}>
          {flat.length === 0 && <p className="palette__empty">{text.noMatch(query.trim())}</p>}
          {sections.map((section) => (
            <div key={section.key} role="group" aria-label={labelOf(section.key)}>
              <div className="palette__group">{labelOf(section.key)}</div>
              {section.items.map((item) => {
                position += 1;
                const index = position;
                const isActive = item === active;
                return (
                  <div
                    key={item.command.id}
                    id={`palette-${item.command.id}`}
                    role="option"
                    aria-selected={isActive}
                    className={`palette__item${isActive ? ' palette__item--active' : ''}`}
                    onMouseMove={() => index !== activeIndex && setActiveIndex(index)}
                    onClick={(event) => run(item, event.metaKey || event.ctrlKey)}
                  >
                    <Icon name={item.command.icon} size={15} className="palette__icon" />
                    <span className="palette__title">
                      {highlight(item.command.title, item.indices)}
                      {item.command.subtitle && <span className="palette__subtitle">{item.command.subtitle}</span>}
                    </span>
                    {item.command.hint && <span className="palette__hint">{item.command.hint}</span>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="palette__footer" aria-hidden="true">
          <span>↑↓ {text.hintChoose}</span>
          <span>↵ {active?.command.enterHint ?? text.hintRun}</span>
          {alternateHint && <span>{`${modifierKey}↵ ${alternateHint}`}</span>}
          <span>esc {text.hintClose}</span>
        </div>
      </div>
    </div>
  );
};
