/**
 * The window's panels and page view, shared by the renderer (which shows them) and the main
 * process (whose View menu shows which ones are on). Kept in the settings between sessions.
 */

/** Panels that can be shown or hidden (View > Panels). Tracks and sections are the side bar's two views. */
export const PANELS = ['toolbar', 'palette', 'sidebar', 'tracks', 'sections', 'fretboard', 'mixer', 'statusBar'] as const;
export type PanelId = (typeof PANELS)[number];
export type Panels = Record<PanelId, boolean>;

export const DEFAULT_PANELS: Panels = {
  toolbar: true,
  palette: true,
  sidebar: true,
  tracks: true,
  sections: true,
  fretboard: true,
  mixer: false,
  statusBar: true,
};

export const PANEL_NAMES: Record<PanelId, string> = {
  toolbar: 'Toolbar',
  palette: 'Note palette',
  sidebar: 'Side bar',
  tracks: 'Tracks',
  sections: 'Sections',
  fretboard: 'Fretboard',
  mixer: 'Mixer',
  statusBar: 'Status bar',
};

/** Page layout: how many A4 sheets are shown side by side. */
export type PageMode = 'one' | 'two' | 'fit';
export type LayoutMode = 'page' | 'horizontal';

export const SIDEBAR_WIDTH = { min: 180, max: 520, default: 260 };
export const ZOOM = { min: 0.5, max: 2.5 };

/**
 * Size of the notation on an A4 sheet (1 = alphaTab's normal size). Smaller notes fit more
 * bars on a line and more lines on a sheet; the zoom still enlarges sheet and notes together.
 */
export const NOTATION = { min: 0.5, max: 1.5, default: 0.75 };
export const NOTATION_STEPS = [0.5, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.25, 1.5];

/** The next notation size up (1) or down (-1) from `size`, staying within the steps. */
export function stepNotation(size: number, dir: 1 | -1): number {
  if (dir > 0) return NOTATION_STEPS.find((s) => s > size + 1e-6) ?? NOTATION_STEPS[NOTATION_STEPS.length - 1];
  return [...NOTATION_STEPS].reverse().find((s) => s < size - 1e-6) ?? NOTATION_STEPS[0];
}

/** What is kept in the settings (key "view"). */
export interface SavedView {
  panels: Panels;
  sidebarWidth: number;
  pages: PageMode;
  layout: LayoutMode;
  zoom: number;
  /** Notation size on the A4 sheets. */
  notation: number;
}

export const DEFAULT_VIEW: SavedView = { panels: DEFAULT_PANELS, sidebarWidth: SIDEBAR_WIDTH.default, pages: 'one', layout: 'page', zoom: 1, notation: NOTATION.default };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Reads stored settings, keeping only valid values; anything missing or wrong gets its default. */
export function readSavedView(raw: unknown): SavedView {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const p = r.panels && typeof r.panels === 'object' ? (r.panels as Record<string, unknown>) : {};
  const panels = { ...DEFAULT_PANELS };
  for (const id of PANELS) if (typeof p[id] === 'boolean') panels[id] = p[id] as boolean;
  const num = (v: unknown, def: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : def);
  return {
    panels,
    sidebarWidth: Math.round(num(r.sidebarWidth, SIDEBAR_WIDTH.default, SIDEBAR_WIDTH.min, SIDEBAR_WIDTH.max)),
    pages: r.pages === 'two' || r.pages === 'fit' ? r.pages : 'one',
    layout: r.layout === 'horizontal' ? 'horizontal' : 'page',
    zoom: Math.round(num(r.zoom, 1, ZOOM.min, ZOOM.max) * 100) / 100,
    notation: Math.round(num(r.notation, NOTATION.default, NOTATION.min, NOTATION.max) * 100) / 100,
  };
}

/**
 * Shows or hides one panel. The side bar holds the tracks and sections views: showing one of
 * them shows the side bar, hiding the last one hides it, and showing an empty side bar shows
 * its tracks.
 */
export function togglePanel(p: Panels, id: PanelId): Panels {
  const next = { ...p, [id]: !p[id] };
  if (id === 'tracks' || id === 'sections') {
    if (next[id]) next.sidebar = true;
    else if (!next.tracks && !next.sections) next.sidebar = false;
  }
  if (id === 'sidebar' && next.sidebar && !next.tracks && !next.sections) next.tracks = true;
  return next;
}

/** True when the side bar is on screen. */
export const sidebarShown = (p: Panels) => p.sidebar && (p.tracks || p.sections);

/**
 * Hides every panel, keeping the score alone in the window; called again it brings back the
 * panels that were open (or the default ones when none were).
 */
export function toggleAllPanels(p: Panels, before: Panels | null): { panels: Panels; before: Panels | null } {
  if (PANELS.some((id) => p[id])) {
    const none = { ...p };
    for (const id of PANELS) none[id] = false;
    return { panels: none, before: p };
  }
  return { panels: before ?? DEFAULT_PANELS, before: null };
}
