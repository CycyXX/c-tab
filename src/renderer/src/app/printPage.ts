import type { Song } from '../model/types';

/** Page margin of the printout and the PDF, in inches (the same as the PDF export's margins). */
export const PRINT_MARGIN_IN = 0.4;

/** Left side of the footer: the song and the printed instrument ("Full score" for several tracks). */
export function footerText(song: Song, tracks: number[]): string {
  const title = song.meta.title.trim() || 'Untitled';
  const part = tracks.length === 1 ? song.tracks[tracks[0]]?.name.trim() : tracks.length > 1 ? 'Full score' : '';
  return part ? `${title} – ${part}` : title;
}

/** A CSS string literal. */
function cssString(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ')}"`;
}

/**
 * The paper and the footer of every printed page: the song and instrument on the left, the page
 * number on the right. Drawn by Chromium in the page margin, so it shows on the printer and in the PDF.
 */
export function pageCss(opts: { pageSize: 'A4' | 'Letter'; landscape: boolean; footer: string }): string {
  const box = 'font: 9pt sans-serif; color: #555; vertical-align: middle;';
  return `@page {
  size: ${opts.pageSize} ${opts.landscape ? 'landscape' : 'portrait'};
  margin: ${PRINT_MARGIN_IN}in;
  @bottom-left { content: ${cssString(opts.footer)}; ${box} }
  @bottom-right { content: counter(page) " / " counter(pages); ${box} }
}`;
}
