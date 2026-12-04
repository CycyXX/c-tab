import type { Beat, Song } from '../model/types';
import type { Cursor, EditorState } from './store';

export interface Pos {
  bar: number;
  beat: number;
}

export interface Range {
  track0: number;
  track1: number;
  voice: number;
  start: Pos;
  end: Pos;
  /** True when the range spans more than one track: whole bars are selected. */
  barMode: boolean;
}

export function comparePos(a: Pos, b: Pos): number {
  return a.bar !== b.bar ? a.bar - b.bar : a.beat - b.beat;
}

export function selectionRange(s: Pick<EditorState, 'anchor' | 'cursor' | 'song'>): Range | null {
  const { anchor, cursor } = s;
  if (!anchor) return null;
  const a = { bar: anchor.bar, beat: anchor.beat };
  const c = { bar: cursor.bar, beat: cursor.beat };
  const [start, end] = comparePos(a, c) <= 0 ? [a, c] : [c, a];
  const track0 = Math.min(anchor.track, cursor.track);
  const track1 = Math.max(anchor.track, cursor.track);
  const barMode = track0 !== track1;
  const r: Range = { track0, track1, voice: cursor.voice, start: { ...start }, end: { ...end }, barMode };
  if (barMode) {
    r.start.beat = 0;
    r.end.beat = Number.MAX_SAFE_INTEGER;
  }
  return r;
}

/** Calls fn for every selected beat of one track (beat indexes within each bar). */
export function forEachBeatInRange(
  song: Song,
  r: Range,
  track: number,
  fn: (beat: Beat, bar: number, index: number) => void,
) {
  const t = song.tracks[track];
  for (let b = r.start.bar; b <= r.end.bar; b++) {
    const beats = t.bars[b].voices[r.voice]?.beats ?? [];
    const from = b === r.start.bar ? r.start.beat : 0;
    const to = b === r.end.bar ? Math.min(r.end.beat, beats.length - 1) : beats.length - 1;
    for (let i = from; i <= to; i++) fn(beats[i], b, i);
  }
}

export function isRangeWholeBars(song: Song, r: Range): boolean {
  if (r.barMode) return true;
  const beats = song.tracks[r.track0].bars[r.end.bar].voices[r.voice]?.beats ?? [];
  return r.start.beat === 0 && r.end.beat >= beats.length - 1;
}

export function cursorInRange(c: Cursor, r: Range): boolean {
  if (c.track < r.track0 || c.track > r.track1) return false;
  const p = { bar: c.bar, beat: c.beat };
  return comparePos(p, r.start) >= 0 && comparePos(p, r.end) <= 0;
}
