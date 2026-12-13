import { beforeEach, describe, expect, it } from 'vitest';
import { LayoutMode, Settings, rendering } from '@coderline/alphatab';
import * as cmd from '../src/renderer/src/editor/commands';
import * as clip from '../src/renderer/src/editor/clipboard';
import { getState, loadDocument, setState } from '../src/renderer/src/editor/store';
import { newSong } from '../src/renderer/src/model/factory';
import { parseSong, serializeSong } from '../src/renderer/src/io/ctabFile';
import { toAlphaTab } from '../src/renderer/src/engine/toAlphaTab';
import { noBreaksOf } from '../src/renderer/src/engine/noBreak';
import type { Song } from '../src/renderer/src/model/types';

/** 24 empty bars; at 900 px alphaTab lays them out as 0–6, 7–14, 15–22, 23. */
function song24(keep: number[] = [], breaks: number[] = []): Song {
  const song = newSong(undefined, 24);
  for (const b of keep) song.masterBars[b].noBreak = true;
  for (const b of breaks) song.masterBars[b].lineBreak = true;
  return song;
}

/** The lines of the page layout as "first-last" bar indexes, after each width in turn (resizing). */
function lines(song: Song, ...widths: number[]): string[] {
  const settings = new Settings();
  settings.core.engine = 'svg';
  settings.core.enableLazyLoading = false;
  settings.display.layoutMode = LayoutMode.Page;
  const { score } = toAlphaTab(song, settings);
  const r = new rendering.ScoreRenderer(settings);
  let systems: string[] = [];
  r.partialRenderFinished.on((e) => {
    if (e.firstMasterBarIndex >= 0) systems.push(`${e.firstMasterBarIndex}-${e.lastMasterBarIndex}`);
  });
  const out: string[] = [];
  widths.forEach((w, i) => {
    systems = [];
    r.width = w;
    if (i === 0) r.renderScore(score, [0]);
    else r.resizeRender();
    out.push(systems.join(' '));
  });
  return out;
}

describe('keep on line (page layout)', () => {
  it('wraps as usual without it', () => {
    expect(lines(song24(), 900)).toEqual(['0-6 7-14 15-22 23-23']);
  });
  it('moves a bar to the next line with the bar before it', () => {
    expect(lines(song24([7]), 900)).toEqual(['0-5 6-13 14-21 22-23']);
  });
  it('starts the next line with a group that does not fit on the rest of the line', () => {
    expect(lines(song24([13, 14, 15, 16]), 900)).toEqual(['0-6 7-11 12-19 20-23']);
    // Three bars in a row: the whole group is measured, not only its first two bars.
    expect(lines(song24([6, 7]), 900)).toEqual(['0-4 5-12 13-20 21-23']);
  });
  it('squeezes a group longer than a line onto one line', () => {
    expect(lines(song24([1, 2, 3, 4, 5, 6, 7, 8, 9]), 900)).toEqual(['0-9 10-17 18-23']);
  });
  it('keeps the groups together when the width changes', () => {
    const song = song24([6, 7]);
    const [, narrow, wide] = lines(song, 900, 600, 900);
    expect(lines(song, 600)).toEqual([narrow]);
    expect(wide).toBe('0-4 5-12 13-20 21-23');
    // Bars 5–7 share a line.
    const line = narrow.split(' ').map((l) => l.split('-').map(Number)).find(([a, b]) => a <= 5 && 5 <= b);
    expect(line?.[1]).toBeGreaterThanOrEqual(7);
  });
  it('lets a line break win, and is ignored on the first bar', () => {
    const song = song24([0, 7], [7]);
    const { score } = toAlphaTab(song, new Settings());
    expect([...noBreaksOf(score)]).toEqual([]);
    expect(lines(song, 900)).toEqual(['0-6 7-14 15-22 23-23']);
  });
});

describe('keep on line (editing)', () => {
  beforeEach(() => {
    loadDocument(newSong([{ kind: 'guitar', strings: 6 }], 8), null);
  });
  it('toggles on the cursor bar and clears its line break', () => {
    cmd.toggleNoBreak(); // the first bar always starts a line
    expect(getState().song.masterBars[0].noBreak).toBeUndefined();
    cmd.setCursor({ bar: 3 });
    cmd.toggleLineBreak();
    cmd.toggleNoBreak();
    expect(getState().song.masterBars[3]).toMatchObject({ noBreak: true });
    expect(getState().song.masterBars[3].lineBreak).toBeUndefined();
    const { score } = toAlphaTab(getState().song, new Settings());
    expect([...noBreaksOf(score)]).toEqual([3]);
    cmd.toggleLineBreak();
    expect(getState().song.masterBars[3]).toMatchObject({ lineBreak: true });
    expect(getState().song.masterBars[3].noBreak).toBeUndefined();
    cmd.toggleNoBreak();
    cmd.toggleNoBreak();
    expect(getState().song.masterBars[3].noBreak).toBeUndefined();
  });
  it('keeps selected bars on one line', () => {
    cmd.setCursor({ bar: 2 });
    setState({ anchor: { ...getState().cursor, bar: 5 } });
    cmd.toggleNoBreak();
    expect(getState().song.masterBars.map((m) => !!m.noBreak)).toEqual([false, false, false, true, true, true, false, false]);
    cmd.toggleNoBreak();
    expect(getState().song.masterBars.some((m) => m.noBreak)).toBe(false);
  });
  it('is saved, and pasted like a line break', () => {
    cmd.updateMasterBars('k', { noBreak: true }, 1, 2);
    const parsed = parseSong(serializeSong(getState().song));
    expect(parsed.masterBars.map((m) => !!m.noBreak)).toEqual([false, true, true, false, false, false, false, false]);
    // Bars 2–3 pasted over bars 5–6: bar 6 comes with its flag, bar 5 keeps its own (none).
    cmd.setCursor({ bar: 1 });
    setState({ anchor: { ...getState().cursor, bar: 2 } });
    expect(clip.copy()).toBe(true);
    cmd.setCursor({ bar: 4, beat: 0 });
    setState({ anchor: null });
    clip.paste(false);
    expect(getState().song.masterBars.map((m) => !!m.noBreak).slice(4, 6)).toEqual([false, true]);
  });
});
