import { getState, setState } from '../editor/store';
import { suggestedFileName } from '../io/ctabFile';
import { runtime } from './runtime';
import { A4, PAGE_MARGIN } from '../engine/pages';
import { footerText, pageCss } from './printPage';

/** Width of the printed score in portrait (px at 96 dpi), and its side borders (STRIP_PADDING). */
const PRINT_WIDTH = { portrait: 720, landscape: 1040 };
const PRINT_BORDERS = 48;

export interface PrintOptions {
  allTracks: boolean;
  landscape: boolean;
  pageSize: 'A4' | 'Letter';
  /** Grey bar numbers, and the printer set to greyscale. */
  greyscale: boolean;
}

/**
 * Renders the whole score (no lazy loading, page layout, the notation size of the A4 sheets) into the print layout,
 * then prints or saves a PDF, and restores the editor view.
 */
export async function printScore(target: 'pdf' | 'printer', opts: PrintOptions) {
  const view = runtime.view;
  if (!view) return;
  const st = getState();
  const tracks = opts.allTracks ? st.song.tracks.map((_, i) => i) : [st.cursor.track];
  document.body.classList.add('printing', opts.landscape ? 'landscape' : 'portrait');
  const page = document.createElement('style');
  page.textContent = pageCss({ pageSize: opts.pageSize, landscape: opts.landscape, footer: footerText(st.song, tracks) });
  document.head.appendChild(page);
  setState({ status: 'Preparing pages…' });
  try {
    // The notes are as large, relative to the paper, as on the sheets on screen, so a portrait
    // page breaks its lines in the same places.
    const scale = (st.view.notation * (PRINT_WIDTH.portrait - PRINT_BORDERS)) / (A4.width - 2 * PAGE_MARGIN);
    await view.renderForPrint(st.song, tracks, opts.landscape ? PRINT_WIDTH.landscape : PRINT_WIDTH.portrait, scale, opts.greyscale);
    if (target === 'pdf') {
      const path = await window.ctab.printToPdf(
        { landscape: opts.landscape, pageSize: opts.pageSize },
        suggestedFileName(st.song, 'pdf'),
      );
      if (path) setState({ status: `Exported ${path}` });
    } else {
      await window.ctab.print({
        landscape: opts.landscape,
        pageSize: opts.pageSize,
        greyscale: opts.greyscale,
      });
    }
  } finally {
    document.body.classList.remove('printing', 'landscape', 'portrait');
    page.remove();
    view.endPrint();
    const s = getState();
    view.render({ song: s.song, view: s.view, tracks: s.view.multiTrack ? s.song.tracks.map((_, i) => i) : [s.cursor.track] });
  }
}
