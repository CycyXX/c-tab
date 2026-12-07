import { useEffect, useRef, useState } from 'react';
import { runCommand } from '../app/registry';
import { shortcutFor } from '../app/keymap';
import { useEditor } from '../editor/store';
import { PANEL_NAMES, PANELS, sidebarShown, type PageMode, type PanelId, type Panels } from '../../../shared/view';

const PANEL_COMMAND: Record<PanelId, string> = {
  toolbar: 'view.toolbar',
  palette: 'view.palette',
  sidebar: 'view.sidebar',
  tracks: 'view.tracks',
  sections: 'view.sections',
  fretboard: 'view.fretboard',
  mixer: 'view.mixer',
  statusBar: 'view.statusBar',
};

/** Whether the panel is on screen (the side bar's views only count while the side bar is open). */
function shown(p: Panels, id: PanelId): boolean {
  if (id === 'sidebar') return sidebarShown(p);
  if (id === 'tracks' || id === 'sections') return p.sidebar && p[id];
  return p[id];
}

/** A window outline with one part filled in, like VS Code's layout buttons. */
function LayoutIcon({ part, on }: { part: 'left' | 'bottom' | 'mixer'; on: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="currentColor" />
      {part === 'left' && <rect x="2" y="3" width="4" height="10" fill="currentColor" opacity={on ? 0.9 : 0.25} />}
      {part === 'left' && <line x1="6.5" y1="3" x2="6.5" y2="13" stroke="currentColor" />}
      {part === 'bottom' && <rect x="2" y="9" width="12" height="4" fill="currentColor" opacity={on ? 0.9 : 0.25} />}
      {part === 'bottom' && <line x1="2" y1="8.5" x2="14" y2="8.5" stroke="currentColor" />}
      {part === 'mixer' &&
        [4.5, 8, 11.5].map((x, i) => (
          <g key={x}>
            <line x1={x} y1="4.5" x2={x} y2="11.5" stroke="currentColor" opacity={on ? 1 : 0.5} />
            <rect x={x - 1.5} y={[6, 9, 5][i]} width="3" height="2" fill="currentColor" opacity={on ? 1 : 0.5} />
          </g>
        ))}
    </svg>
  );
}

function tip(label: string, command: string) {
  const k = shortcutFor(command);
  return k ? `${label} (${k})` : label;
}

/** The menu behind the layout button: every panel, and how the pages are shown. */
function LayoutMenu({ onClose }: { onClose: () => void }) {
  const panels = useEditor((s) => s.view.panels);
  const layout = useEditor((s) => s.view.layout);
  const pages = useEditor((s) => s.view.pages);
  const anyShown = PANELS.some((id) => panels[id]);
  const run = (command: string, arg?: unknown) => () => runCommand(command, arg);
  const pageOptions: { mode: PageMode; label: string }[] = [
    { mode: 'one', label: 'One page' },
    { mode: 'two', label: 'Two pages side by side' },
    { mode: 'fit', label: 'As many pages as fit' },
  ];

  return (
    <div className="layout-menu" role="menu" onMouseDown={(e) => e.preventDefault()}>
      <div className="lm-title">Panels</div>
      {PANELS.map((id) => (
        <button
          key={id}
          role="menuitemcheckbox"
          aria-checked={shown(panels, id)}
          className={`lm-item ${id === 'tracks' || id === 'sections' ? 'indent' : ''}`}
          onClick={run(PANEL_COMMAND[id])}
        >
          <span className="lm-check">{shown(panels, id) ? '✓' : ''}</span>
          <span className="lm-label">{PANEL_NAMES[id]}</span>
          <span className="lm-keys">{shortcutFor(PANEL_COMMAND[id]) ?? ''}</span>
        </button>
      ))}
      <button
        role="menuitem"
        className="lm-item"
        onClick={() => {
          runCommand('view.hidePanels');
          onClose();
        }}
      >
        <span className="lm-check" />
        <span className="lm-label">{anyShown ? 'Hide all panels' : 'Show panels again'}</span>
        <span className="lm-keys">{shortcutFor('view.hidePanels') ?? ''}</span>
      </button>
      <div className="lm-sep" />
      <div className="lm-title">Score</div>
      <button role="menuitemradio" aria-checked={layout === 'horizontal'} className="lm-item" onClick={run('view.layout', 'horizontal')}>
        <span className="lm-check">{layout === 'horizontal' ? '●' : ''}</span>
        <span className="lm-label">Horizontal (one long line)</span>
        <span className="lm-keys">{shortcutFor('view.layout', 'horizontal') ?? ''}</span>
      </button>
      {pageOptions.map((o) => {
        const on = layout === 'page' && pages === o.mode;
        return (
          <button key={o.mode} role="menuitemradio" aria-checked={on} className="lm-item" onClick={run('view.pages', o.mode)}>
            <span className="lm-check">{on ? '●' : ''}</span>
            <span className="lm-label">A4 sheets: {o.label.toLowerCase()}</span>
            <span className="lm-keys" />
          </button>
        );
      })}
    </div>
  );
}

/**
 * Buttons at the right of the toolbar that show and hide the panels, like the layout
 * buttons in VS Code's title bar: side bar, fretboard, mixer, and a menu with everything.
 */
export function LayoutControls() {
  const panels = useEditor((s) => s.view.panels);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = (command: string, label: string, part: 'left' | 'bottom' | 'mixer', on: boolean) => (
    <button
      className={`tb icon ${on ? 'active' : ''}`}
      title={tip(label, command)}
      aria-label={label}
      aria-pressed={on}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => runCommand(command)}
    >
      <LayoutIcon part={part} on={on} />
    </button>
  );

  return (
    <div className="group layout-controls" ref={ref}>
      {toggle('view.sidebar', 'Show / hide the side bar (tracks, sections)', 'left', sidebarShown(panels))}
      {toggle('view.fretboard', 'Show / hide the fretboard', 'bottom', panels.fretboard)}
      {toggle('view.mixer', 'Show / hide the mixer', 'mixer', panels.mixer)}
      <button
        className={`tb ${open ? 'active' : ''}`}
        title="Customize layout: panels and page view"
        aria-label="Customize layout"
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        ⋯
      </button>
      {open && <LayoutMenu onClose={() => setOpen(false)} />}
    </div>
  );
}
