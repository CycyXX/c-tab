import { useMemo, useRef, useState } from 'react';
import { paletteEntries, paletteId, searchPalette, type PaletteEntry } from '../../app/palette';
import { displayKeys } from '../../app/keymap';
import { runCommand } from '../../app/registry';
import { Dialog, closeDialog } from './Dialog';

/** Recently run palette entries, most recent first (for this session). */
const recent: string[] = [];

function run(e: PaletteEntry) {
  const id = paletteId(e);
  const i = recent.indexOf(id);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(id);
  recent.length = Math.min(recent.length, 8);
  // Close first: the command may open a dialog of its own.
  closeDialog();
  runCommand(e.command, e.arg);
}

/** Ctrl+Shift+P: find any command by typing part of its name. */
export function CommandPalette() {
  const entries = useMemo(paletteEntries, []);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const results = useMemo(() => searchPalette(entries, query, recent).slice(0, 60), [entries, query]);
  const selected = results[Math.min(index, results.length - 1)];

  const move = (d: number) => {
    if (!results.length) return;
    const next = (Math.min(index, results.length - 1) + d + results.length) % results.length;
    setIndex(next);
    listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <Dialog
      title="Commands"
      wide
      okLabel="Run"
      onOk={() => {
        if (selected) run(selected);
        return false;
      }}
    >
      <input
        data-autofocus
        className="palette-input"
        placeholder="Type a command, e.g. palm mute, transpose, loop…"
        value={query}
        aria-label="Command"
        aria-controls="palette-list"
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            move(e.key === 'ArrowDown' ? 1 : -1);
          }
        }}
      />
      <div className="palette-list" id="palette-list" role="listbox" ref={listRef}>
        {results.map((e, i) => (
          <div
            key={paletteId(e)}
            role="option"
            aria-selected={e === selected}
            className={`palette-item ${e === selected ? 'active' : ''}`}
            onMouseMove={() => i !== index && setIndex(i)}
            onClick={() => run(e)}
          >
            <span className="palette-group">{e.group}</span>
            <span className="palette-label">{e.label}</span>
            <span className="keys">
              {e.keys.slice(0, 2).map((k) => (
                <kbd key={k}>{displayKeys(k)}</kbd>
              ))}
            </span>
          </div>
        ))}
        {!results.length && <div className="hint">No command matches “{query}”.</div>}
      </div>
    </Dialog>
  );
}
