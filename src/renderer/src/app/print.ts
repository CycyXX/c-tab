import { getState, setState } from '../editor/store';
import { suggestedFileName } from '../io/ctabFile';
import { runtime } from './runtime';

export interface PrintOptions {
  allTracks: boolean;
  landscape: boolean;
  pageSize: 'A4' | 'Letter';
}

/**
 * Renders the whole score (no lazy loading, page layout, 100 %) into the print layout,
 * then prints or saves a PDF, and restores the editor view.
 */
export async function printScore(target: 'pdf' | 'printer', opts: PrintOptions) {
  const view = runtime.view;
  if (!view) return;
  const st = getState();
  const tracks = opts.allTracks ? st.song.tracks.map((_, i) => i) : [st.cursor.track];
  document.body.classList.add('printing', opts.landscape ? 'landscape' : 'portrait');
  setState({ status: 'Preparing pages…' });
  try {
    await view.renderForPrint(st.song, tracks, opts.landscape ? 1040 : 720);
    if (target === 'pdf') {
      const path = await window.ctab.printToPdf(
        { landscape: opts.landscape, pageSize: opts.pageSize },
        suggestedFileName(st.song, 'pdf'),
      );
      if (path) setState({ status: `Exported ${path}` });
    } else {
      await window.ctab.print();
    }
  } finally {
    document.body.classList.remove('printing', 'landscape', 'portrait');
    view.endPrint();
    const s = getState();
    view.render({ song: s.song, view: s.view, tracks: s.view.multiTrack ? s.song.tracks.map((_, i) => i) : [s.cursor.track] });
  }
}
