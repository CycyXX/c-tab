import { describe, expect, it } from 'vitest';
import { newSong } from '../src/renderer/src/model/factory';
import { footerText, pageCss } from '../src/renderer/src/app/printPage';

describe('print footer', () => {
  it('names the song and the printed instrument', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }, { kind: 'bass', strings: 4 }]);
    song.meta.title = 'B67';
    song.tracks[1].name = 'Bass';
    expect(footerText(song, [1])).toBe('B67 – Bass');
    expect(footerText(song, [0, 1])).toBe('B67 – Full score');
    song.meta.title = '  ';
    expect(footerText(song, [1])).toBe('Untitled – Bass');
  });

  it('puts the footer and the page numbers into the page margin', () => {
    const css = pageCss({ pageSize: 'Letter', landscape: true, footer: 'Say "hi" \\ now' });
    expect(css).toContain('size: Letter landscape');
    expect(css).toContain('@bottom-left { content: "Say \\"hi\\" \\\\ now";');
    expect(css).toContain('@bottom-right { content: counter(page) " / " counter(pages);');
  });
});
