import type { PageMode } from '../../../shared/view';

/** One A4 sheet at 100 % zoom: 210 × 297 mm at 96 px per inch. */
export const A4 = { width: 794, height: 1123 };
/** Margin of the sheet, left/right (the score's padding) and top/bottom (px at 100 % zoom; 48 px ≈ 13 mm). */
export const PAGE_MARGIN = 48;
/** Space between the sheets and around them, in screen pixels. */
export const PAGE_GAP = 24;

/** A block of the rendered score (a line of music, the title…), top to bottom. */
export interface Block {
  y: number;
  h: number;
}

export interface Placement {
  page: number;
  /** Top of the block, measured from the top of its sheet. */
  y: number;
}

/**
 * Puts the blocks onto sheets of `pageHeight`, in order, without ever cutting one in two: a
 * block that does not fit below the bottom margin starts the next sheet. The space between
 * two blocks is kept, except at the top of a sheet. A block taller than a sheet gets a sheet
 * of its own and runs over its bottom. `blocks` must be sorted by `y`.
 */
export function paginate(blocks: Block[], pageHeight: number, margin: number): { placements: Placement[]; pages: number } {
  const bottom = pageHeight - margin;
  const placements: Placement[] = [];
  let page = 0;
  let cur = margin;
  let onPage = 0;
  let prevEnd = blocks.length ? blocks[0].y : 0;
  for (const b of blocks) {
    let top = cur + (onPage > 0 ? Math.max(0, b.y - prevEnd) : 0);
    if (onPage > 0 && top + b.h > bottom) {
      page++;
      top = margin;
      onPage = 0;
    }
    placements.push({ page, y: top });
    cur = top + b.h;
    prevEnd = b.y + b.h;
    onPage++;
  }
  return { placements, pages: page + 1 };
}

/** How many sheets are shown side by side: never more than there are sheets. */
export function pageColumns(mode: PageMode, pageWidth: number, available: number, pages: number): number {
  const want = mode === 'one' ? 1 : mode === 'two' ? 2 : Math.floor((available + PAGE_GAP) / (pageWidth + PAGE_GAP));
  return Math.max(1, Math.min(want, pages));
}

/** Top left corner of a sheet: sheets fill a row from left to right, then the next row. */
export function pageOrigin(page: number, columns: number, pageWidth: number, pageHeight: number) {
  return { x: (page % columns) * (pageWidth + PAGE_GAP), y: Math.floor(page / columns) * (pageHeight + PAGE_GAP) };
}

/** Size of all the sheets together. */
export function spreadSize(pages: number, columns: number, pageWidth: number, pageHeight: number) {
  const rows = Math.ceil(pages / columns);
  return { width: columns * pageWidth + (columns - 1) * PAGE_GAP, height: rows * pageHeight + (rows - 1) * PAGE_GAP };
}
