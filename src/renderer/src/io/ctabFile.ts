import { emptyBar, emptyMeta, newMasterBar } from '../model/factory';
import type { Song } from '../model/types';

export function serializeSong(song: Song): string {
  return JSON.stringify(song, null, 1);
}

export class SongFormatError extends Error {}

/**
 * Parses a .ctab file and repairs anything that would break the editor's invariants
 * (missing bars, missing voices, bad values), so a hand-edited file still opens.
 */
export function parseSong(text: string): Song {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SongFormatError('The file is not valid JSON.');
  }
  const s = raw as Partial<Song>;
  if (!s || typeof s !== 'object' || s.format !== 'ctab') throw new SongFormatError('This is not a C-Tab song file.');
  if (typeof s.version !== 'number' || s.version > 1) throw new SongFormatError('This file was made by a newer version of C-Tab.');
  const song: Song = {
    format: 'ctab',
    version: 1,
    meta: { ...emptyMeta(), ...(s.meta ?? {}) },
    tempo: typeof s.tempo === 'number' && s.tempo > 0 ? s.tempo : 120,
    masterBars: Array.isArray(s.masterBars) && s.masterBars.length ? s.masterBars : [newMasterBar()],
    tracks: Array.isArray(s.tracks) ? s.tracks : [],
    reference: s.reference,
  };
  if (!song.tracks.length) throw new SongFormatError('The song has no tracks.');
  for (const mb of song.masterBars) {
    if (!(mb.num > 0)) mb.num = 4;
    if (![1, 2, 4, 8, 16, 32].includes(mb.den)) mb.den = 4;
    if (typeof mb.key !== 'number') mb.key = 0;
  }
  for (const t of song.tracks) {
    if (!Array.isArray(t.bars)) t.bars = [];
    while (t.bars.length < song.masterBars.length) t.bars.push(emptyBar());
    t.bars.length = song.masterBars.length;
    for (const b of t.bars) {
      if (!Array.isArray(b.voices) || b.voices.length === 0) b.voices = [{ beats: [] }];
      for (const v of b.voices) {
        if (!Array.isArray(v.beats)) v.beats = [];
        for (const beat of v.beats) {
          if (!Array.isArray(beat.notes)) beat.notes = [];
          beat.notes = beat.notes.filter((n) => n.string >= 0 && n.string < t.tuning.length);
        }
      }
    }
    t.volume ??= 0.8;
    t.pan ??= 0;
    t.capo ??= 0;
    t.view ??= t.kind === 'drums' ? 'score' : 'both';
    t.mute ??= false;
    t.solo ??= false;
  }
  return song;
}

export function suggestedFileName(song: Song, ext: string): string {
  const base = [song.meta.artist, song.meta.title].filter(Boolean).join(' - ') || 'Untitled';
  return `${base.replace(/[\\/:*?"<>|]/g, '_')}.${ext}`;
}
