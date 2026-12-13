import { TICK_EPS, beatTicks, voiceFill } from '../model/durations';
import { placePitches } from '../model/pitch';
import type { Bar, Beat, MasterBar, Song, Track, TrackKind } from '../model/types';
import { deleteBeat, deleteSelection } from './commands';
import { ensureBarCount, insertMasterBars, reflowVoice, voiceOf } from './ops';
import { forEachBeatInRange, isRangeWholeBars, selectionRange } from './selection';
import { edit, getState, setState } from './store';

interface SourceTrack {
  kind: TrackKind;
  tuning: number[];
}

export interface BeatsClip {
  kind: 'beats';
  source: SourceTrack;
  beats: Beat[];
}

export interface BarsClip {
  kind: 'bars';
  masterBars: MasterBar[];
  tracks: (SourceTrack & { bars: Bar[] })[];
}

export type Clip = BeatsClip | BarsClip;

let clip: Clip | null = null;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export function hasClip() {
  return clip !== null;
}

export function copy(): boolean {
  const st = getState();
  const { song, cursor } = st;
  const r = selectionRange(st);
  if (!r) {
    const beat = song.tracks[cursor.track].bars[cursor.bar].voices[cursor.voice]?.beats[cursor.beat];
    if (!beat) {
      setState({ status: 'Nothing to copy' });
      return false;
    }
    const t = song.tracks[cursor.track];
    clip = { kind: 'beats', source: { kind: t.kind, tuning: [...t.tuning] }, beats: [clone(beat)] };
    setState({ status: 'Copied 1 beat' });
    return true;
  }
  if (isRangeWholeBars(song, r)) {
    const tracks = [];
    for (let t = r.track0; t <= r.track1; t++) {
      const tr = song.tracks[t];
      tracks.push({ kind: tr.kind, tuning: [...tr.tuning], bars: clone(tr.bars.slice(r.start.bar, r.end.bar + 1)) });
    }
    // A pasted bar is never a pickup (only the song's first bar can be one), and section
    // markers stay where they are: a copied chorus is not a second "Chorus" section.
    const masterBars = clone(song.masterBars.slice(r.start.bar, r.end.bar + 1)).map(({ pickup: _, section: __, ...mb }) => mb);
    clip = { kind: 'bars', masterBars, tracks };
    const n = r.end.bar - r.start.bar + 1;
    setState({ status: `Copied ${n} bar${n > 1 ? 's' : ''}${tracks.length > 1 ? ` in ${tracks.length} tracks` : ''}` });
    return true;
  }
  const beats: Beat[] = [];
  forEachBeatInRange(song, r, r.track0, (b) => beats.push(clone(b)));
  const t = song.tracks[r.track0];
  clip = { kind: 'beats', source: { kind: t.kind, tuning: [...t.tuning] }, beats };
  setState({ status: `Copied ${beats.length} beat${beats.length > 1 ? 's' : ''}` });
  return true;
}

export function cut() {
  if (!copy()) return;
  // Without a selection the beat under the cursor was copied: remove it.
  if (selectionRange(getState())) deleteSelection();
  else deleteBeat();
}

/** Adapts beats from one track to another: re-frets for a different tuning. */
function adaptBeats(beats: Beat[], from: SourceTrack, to: Track): Beat[] {
  const out = clone(beats);
  const sameTuning = from.kind === to.kind && from.tuning.join() === to.tuning.join();
  if (sameTuning) return out;
  for (const b of out) {
    if (from.kind === 'drums' || to.kind === 'drums') {
      if (from.kind === 'drums' && to.kind === 'drums') {
        // Map by drum id.
        b.notes = b.notes
          .map((n) => ({ ...n, string: to.tuning.indexOf(from.tuning[n.string]) }))
          .filter((n) => n.string >= 0);
      } else b.notes = [];
      continue;
    }
    // Guitar -> bass doubles the part an octave lower (and bass -> guitar an octave higher),
    // which is how a bass line follows a riff. Falls back to the same pitch if it doesn't fit.
    const octave = from.kind === 'guitar' && to.kind === 'bass' ? -12 : from.kind === 'bass' && to.kind === 'guitar' ? 12 : 0;
    // Prefer the same string counted from the bottom (so low-string riffs stay on low strings).
    const pref = b.notes.map((n) => {
      const fromBottom = from.tuning.length - 1 - n.string;
      const s = to.tuning.length - 1 - fromBottom;
      return s >= 0 ? s : undefined;
    });
    const place = (shift: number) =>
      placePitches(
        to.tuning,
        b.notes.map((n) => from.tuning[n.string] + n.fret + shift),
        pref,
      );
    let placed = place(octave);
    if (octave && placed.some((p) => !p)) placed = place(0);
    b.notes = b.notes
      .map((n, i) => (placed[i] ? { ...n, string: placed[i]!.string, fret: placed[i]!.fret } : null))
      .filter((n): n is NonNullable<typeof n> => n !== null)
      .sort((a, b2) => a.string - b2.string);
  }
  return out;
}

export function paste(insert: boolean) {
  if (!clip) {
    setState({ status: 'Clipboard is empty' });
    return;
  }
  const c0 = clip;
  if (c0.kind === 'bars') {
    // Over a selection, bars go to its first bar and top track (the cursor may be at either end).
    const r = selectionRange(getState());
    pasteBars(c0, insert, r?.start.bar, r?.track0);
  } else pasteBeats(c0, insert);
}

/** Bar properties that belong to the place in the song, not to the music: pasting over a bar keeps them. */
const KEPT_ON_PASTE = ['repeatStart', 'repeatEnd', 'endings', 'directions', 'tempo', 'tempoRamp', 'doubleBar'] as const;

function pasteBars(c0: BarsClip, insert: boolean, at?: number, firstTrack?: number) {
  const n = c0.masterBars.length;
  edit(insert ? 'Paste insert bars' : 'Paste bars', (song, c) => {
    const start = at ?? c.bar;
    if (insert) insertMasterBars(song as Song, start, n);
    else ensureBarCount(song as Song, start + n);
    for (let i = 0; i < n; i++) {
      const mb = clone(c0.masterBars[i]);
      // Breaks inside the copied passage come along, so it is laid out the same way. The first
      // bar keeps the break of the bar it replaces (none when inserting), so Ctrl+D on a bar
      // that starts a line does not start yet another line.
      if (i === 0) {
        const old = insert ? undefined : song.masterBars[start];
        for (const k of ['lineBreak', 'noBreak'] as const) {
          if (old?.[k]) mb[k] = true;
          else delete mb[k];
        }
      }
      // Bars pasted over keep their own section markers; pasted bars bring none.
      const old = insert ? undefined : song.masterBars[start + i];
      delete mb.section;
      if (old?.section) mb.section = old.section;
      // Bars pasted over also keep the song's structure: their repeat signs, alternate endings,
      // jumps, tempo changes and double bars. Only the music (time, key, feel) is replaced.
      const kept = mb as unknown as Record<string, unknown>;
      if (old) for (const k of KEPT_ON_PASTE) kept[k] = Array.isArray(old[k]) ? [...(old[k] as unknown[])] : old[k];
      for (const k of KEPT_ON_PASTE) if (kept[k] === undefined) delete kept[k];
      song.masterBars[start + i] = mb;
    }
    c0.tracks.forEach((src, k) => {
      const ti = (firstTrack ?? c.track) + k;
      if (ti >= song.tracks.length) return;
      const target = song.tracks[ti] as Track;
      for (let i = 0; i < n; i++) {
        const bar = clone(src.bars[i]);
        for (const v of bar.voices) v.beats = adaptBeats(v.beats, src, target);
        target.bars[start + i] = bar;
      }
    });
    // The cursor goes to the end of the pasted bars: the bar after them, or their last beat.
    if (start + n < song.masterBars.length) return { ...c, bar: start + n, beat: 0 };
    const last = voiceOf(song as Song, c.track, start + n - 1, c.voice).beats.length;
    return { ...c, bar: start + n - 1, beat: Math.max(0, last - 1) };
  });
}

function pasteBeats(c0: BeatsClip, insert: boolean) {
  edit(insert ? 'Paste insert' : 'Paste', (song, c) => {
    const target = song.tracks[c.track] as Track;
    const beats = adaptBeats(c0.beats, c0.source, target);
    const v = voiceOf(song as Song, c.track, c.bar, c.voice);
    const at = Math.min(c.beat, v.beats.length);
    if (!insert) {
      // Overwrite: remove as much music as is pasted, starting at the cursor.
      let need = beats.reduce((s, b) => s + beatTicks(b), 0);
      let bar = c.bar;
      let idx = at;
      while (need > TICK_EPS && bar < song.masterBars.length) {
        const vv = voiceOf(song as Song, c.track, bar, c.voice);
        while (need > TICK_EPS && idx < vv.beats.length) {
          need -= beatTicks(vv.beats[idx]);
          vv.beats.splice(idx, 1);
        }
        bar++;
        idx = 0;
        if (need > TICK_EPS && bar < song.masterBars.length && voiceOf(song as Song, c.track, bar, c.voice).beats.length === 0)
          break;
      }
    }
    const before = v.beats.slice(0, at).reduce((s, b) => s + beatTicks(b), 0);
    v.beats.splice(at, 0, ...beats);
    reflowVoice(song as Song, c.track, c.voice, c.bar);
    // The cursor goes to the end of the pasted beats, ready to paste or type what follows.
    const pasted = beats.reduce((s, b) => s + beatTicks(b), 0);
    return { ...c, ...positionAfter(song as Song, c.track, c.voice, c.bar, before + pasted) };
  });
}

/**
 * Where the cursor goes after `ticks` of music in a voice, counted from the start of `bar`:
 * the beat that starts there, the free place at the end of a bar that is not full, or the
 * first beat of the next bar. At the end of the song, the last beat.
 */
export function positionAfter(song: Song, track: number, voice: number, bar: number, ticks: number): { bar: number; beat: number } {
  let rest = ticks;
  for (let b = bar; b < song.masterBars.length; b++) {
    const v = voiceOf(song, track, b, voice);
    for (let i = 0; i < v.beats.length; i++) {
      if (rest <= TICK_EPS) return { bar: b, beat: i };
      rest -= beatTicks(v.beats[i]);
    }
    if (rest <= TICK_EPS) {
      if (v.beats.length === 0 || voiceFill(v, song.masterBars[b]) === 'under') return { bar: b, beat: v.beats.length };
      if (b + 1 < song.masterBars.length) return { bar: b + 1, beat: 0 };
      return { bar: b, beat: v.beats.length - 1 };
    }
  }
  const lastBar = song.masterBars.length - 1;
  return { bar: lastBar, beat: Math.max(0, voiceOf(song, track, lastBar, voice).beats.length - 1) };
}

/** Ctrl+D: repeats the selection right after itself. */
export function duplicate() {
  const st = getState();
  const r = selectionRange(st);
  if (!r) {
    // Without a selection, duplicate the bar at the cursor.
    setState({ anchor: { ...st.cursor, beat: 0 }, cursor: { ...st.cursor, beat: Number.MAX_SAFE_INTEGER } });
  }
  const rr = selectionRange(getState());
  if (!rr || !copy()) return;
  const c0 = clip!;
  if (c0.kind === 'bars') {
    pasteBars(c0, true, rr.end.bar + 1, rr.track0);
    // Select the new copy so Ctrl+D can be pressed again.
    const n = c0.masterBars.length;
    const s2 = getState();
    setState({
      anchor: { ...s2.cursor, track: rr.track0, bar: rr.end.bar + 1, beat: 0 },
      cursor: { ...s2.cursor, track: rr.track1, bar: rr.end.bar + n, beat: Number.MAX_SAFE_INTEGER },
    });
    clampSelection();
  } else {
    setState({ cursor: { ...getState().cursor, bar: rr.end.bar, beat: rr.end.beat + 1 }, anchor: null });
    pasteBeats(c0, true);
  }
}

function clampSelection() {
  const s2 = getState();
  const beats = s2.song.tracks[s2.cursor.track].bars[s2.cursor.bar].voices[s2.cursor.voice]?.beats.length ?? 0;
  if (s2.cursor.beat > beats) setState({ cursor: { ...s2.cursor, beat: Math.max(0, beats - 1) } });
}
