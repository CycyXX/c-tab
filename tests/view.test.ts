import { describe, expect, it } from 'vitest';
import { A4, PAGE_GAP, pageColumns, pageOrigin, paginate, spreadSize } from '../src/renderer/src/engine/pages';
import { DEFAULT_PANELS, NOTATION, readSavedView, sidebarShown, stepNotation, toggleAllPanels, togglePanel } from '../src/shared/view';

describe('A4 page layout', () => {
  const H = 1000;
  const M = 50;

  it('fills a sheet, then starts the next one without cutting a block', () => {
    // Title (60) then lines of music of 200 each, one after the other.
    const blocks = [{ y: 24, h: 60 }, ...Array.from({ length: 6 }, (_, i) => ({ y: 84 + i * 200, h: 200 }))];
    const { placements, pages } = paginate(blocks, H, M);
    // Sheet 1: title at the top margin, then 4 lines (50 + 60 + 4 × 200 = 910 ≤ 950).
    expect(placements[0]).toEqual({ page: 0, y: 50 });
    expect(placements[1]).toEqual({ page: 0, y: 110 });
    expect(placements[4]).toEqual({ page: 0, y: 710 });
    // The fifth line would end at 1110, below the margin: it opens sheet 2 at the top margin.
    expect(placements[5]).toEqual({ page: 1, y: 50 });
    expect(placements[6]).toEqual({ page: 1, y: 250 });
    expect(pages).toBe(2);
    for (const p of placements) expect(p.y + 200).toBeLessThanOrEqual(H - M + 0.001);
  });

  it('keeps the space between blocks, except at the top of a sheet', () => {
    const { placements } = paginate(
      [
        { y: 0, h: 100 },
        { y: 130, h: 100 },
        { y: 900, h: 300 },
      ],
      H,
      M,
    );
    expect(placements[1].y).toBe(50 + 100 + 30);
    // 280 + 670 + 300 does not fit: next sheet, the gap dropped.
    expect(placements[2]).toEqual({ page: 1, y: 50 });
  });

  it('gives a block taller than a sheet a sheet of its own', () => {
    const { placements, pages } = paginate(
      [
        { y: 0, h: 100 },
        { y: 100, h: 1500 },
        { y: 1600, h: 100 },
      ],
      H,
      M,
    );
    expect(placements.map((p) => p.page)).toEqual([0, 1, 2]);
    expect(pages).toBe(3);
  });

  it('always shows at least one sheet', () => {
    expect(paginate([], H, M).pages).toBe(1);
  });

  it('puts as many sheets side by side as asked, as fit, and never more than there are', () => {
    const w = A4.width;
    expect(pageColumns('one', w, 5000, 10)).toBe(1);
    expect(pageColumns('two', w, 100, 10)).toBe(2);
    expect(pageColumns('two', w, 5000, 1)).toBe(1);
    expect(pageColumns('fit', w, 3 * w + 2 * PAGE_GAP, 10)).toBe(3);
    expect(pageColumns('fit', w, 3 * w + 2 * PAGE_GAP - 1, 10)).toBe(2);
    expect(pageColumns('fit', w, 300, 10)).toBe(1);
    expect(pageColumns('fit', w, 10000, 4)).toBe(4);
  });

  it('places sheets in rows, left to right', () => {
    expect(pageOrigin(0, 2, 100, 200)).toEqual({ x: 0, y: 0 });
    expect(pageOrigin(1, 2, 100, 200)).toEqual({ x: 100 + PAGE_GAP, y: 0 });
    expect(pageOrigin(2, 2, 100, 200)).toEqual({ x: 0, y: 200 + PAGE_GAP });
    expect(spreadSize(3, 2, 100, 200)).toEqual({ width: 200 + PAGE_GAP, height: 400 + PAGE_GAP });
    expect(spreadSize(1, 1, 100, 200)).toEqual({ width: 100, height: 200 });
  });
});

describe('panels', () => {
  it('shows and hides one panel', () => {
    const p = togglePanel(DEFAULT_PANELS, 'fretboard');
    expect(p.fretboard).toBe(false);
    expect(togglePanel(p, 'fretboard').fretboard).toBe(true);
    expect(DEFAULT_PANELS.fretboard).toBe(true);
  });

  it('hides the side bar with its last view and shows it with either view', () => {
    let p = togglePanel(DEFAULT_PANELS, 'sections');
    expect(sidebarShown(p)).toBe(true);
    p = togglePanel(p, 'tracks');
    expect(p.sidebar).toBe(false);
    expect(sidebarShown(p)).toBe(false);
    // Showing the empty side bar shows its tracks.
    const q = togglePanel(p, 'sidebar');
    expect(q).toMatchObject({ sidebar: true, tracks: true, sections: false });
    // Showing a view shows the side bar too.
    expect(togglePanel(p, 'sections')).toMatchObject({ sidebar: true, sections: true });
  });

  it('keeps the views when the side bar is hidden and shown again', () => {
    const hidden = togglePanel(DEFAULT_PANELS, 'sidebar');
    expect(sidebarShown(hidden)).toBe(false);
    expect(togglePanel(hidden, 'sidebar')).toEqual(DEFAULT_PANELS);
  });

  it('hides all panels and brings back the ones that were open', () => {
    const open = { ...DEFAULT_PANELS, mixer: true, palette: false };
    const r = toggleAllPanels(open, null);
    expect(Object.values(r.panels).every((v) => !v)).toBe(true);
    expect(toggleAllPanels(r.panels, r.before)).toEqual({ panels: open, before: null });
    // Nothing remembered: the default panels.
    expect(toggleAllPanels(r.panels, null).panels).toEqual(DEFAULT_PANELS);
  });

  it('reads saved settings, ignoring invalid values', () => {
    expect(readSavedView(undefined)).toEqual({ panels: DEFAULT_PANELS, sidebarWidth: 260, pages: 'one', layout: 'page', zoom: 1, notation: NOTATION.default });
    const v = readSavedView({ panels: { mixer: true, toolbar: 'no', bogus: true }, sidebarWidth: 9999, pages: 'fit', layout: 'x', zoom: 1.234, notation: 0.1 });
    expect(v.panels).toEqual({ ...DEFAULT_PANELS, mixer: true });
    expect(v.sidebarWidth).toBe(520);
    expect(v.pages).toBe('fit');
    expect(v.layout).toBe('page');
    expect(v.zoom).toBe(1.23);
    expect(v.notation).toBe(NOTATION.min);
  });

  it('steps the notation size up and down, stopping at the ends', () => {
    expect(stepNotation(0.75, -1)).toBe(0.7);
    expect(stepNotation(0.75, 1)).toBe(0.8);
    // A size between two steps goes to the nearest step in that direction.
    expect(stepNotation(0.77, -1)).toBe(0.75);
    expect(stepNotation(0.77, 1)).toBe(0.8);
    expect(stepNotation(0.5, -1)).toBe(0.5);
    expect(stepNotation(1.5, 1)).toBe(1.5);
  });
});
