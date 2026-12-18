/**
 * Editor commands: everything the keyboard, menus, toolbar and mouse can do to the song.
 */
import type { Draft } from 'immer';
import { barTicks, beatTicks, fitToBar, longer, longerWithin, shorter, voiceFill } from '../model/durations';
import { clampCapo, clampPitch, clampTempo, clampTimeDen, clampTimeNum } from '../model/limits';
import { emptyBar, newTrack, type NewTrackOptions } from '../model/factory';
import { MAX_FRET, placePitches } from '../model/pitch';
import { withFirstFret } from '../model/chords';
import type { Beat, ChordShape, Dynamic, DurationValue, LyricsVerse, MasterBar, Note, Song, SongMeta, StaffView, Track, Voice } from '../model/types';
import {
  deleteMasterBars,
  fillWithRests,
  insertMasterBars,
  noteOnString,
  putNote,
  reflowVoice,
  voiceOf,
} from './ops';
import { forEachBeatInRange, selectionRange, type Range } from './selection';
import { clampCursor, edit, getState, setState, type Cursor, type InputState } from './store';

// ---------------------------------------------------------------------------------------
// Helpers

const s = getState;

function cursorBeats(song: Song, c: Cursor): Beat[] {
  return song.tracks[c.track].bars[c.bar].voices[c.voice]?.beats ?? [];
}

function cursorBeat(song: Song, c: Cursor): Beat | undefined {
  return cursorBeats(song, c)[c.beat];
}

function status(msg: string) {
  setState({ status: msg });
}

function isDrums(song: Song, track: number) {
  return song.tracks[track].kind === 'drums';
}

/** Runs fn on the selected beats (all selected tracks), or on the beat under the cursor. */
function forTargetBeats(
  song: Draft<Song>,
  c: Cursor,
  r: Range | null,
  fn: (beat: Draft<Beat>, track: number, bar: number) => void,
) {
  if (r) {
    for (let t = r.track0; t <= r.track1; t++) forEachBeatInRange(song as Song, r, t, (b, bar) => fn(b as Draft<Beat>, t, bar));
    return;
  }
  const picked = s().picked;
  if (picked.length) {
    // The beats the picked notes are in, each once.
    const seen = new Set<string>();
    for (const p of picked) {
      const key = `${p.track}:${p.bar}:${p.voice}:${p.beat}`;
      const beat = cursorBeat(song as Song, p);
      if (!beat || seen.has(key)) continue;
      seen.add(key);
      fn(beat as Draft<Beat>, p.track, p.bar);
    }
    return;
  }
  const beat = cursorBeat(song as Song, c);
  if (beat) fn(beat as Draft<Beat>, c.track, c.bar);
}

/** The picked notes that are still there, in song order. */
function pickedNotesAt(song: Draft<Song>): NoteAt[] {
  const out: NoteAt[] = [];
  for (const p of s().picked) {
    const beat = cursorBeat(song as Song, p);
    const n = beat && noteOnString(beat, p.string);
    if (n) out.push({ note: n as Draft<Note>, at: p });
  }
  return out;
}

/** Notes targeted by note effects: all notes in the selection, or the note under the cursor. */
function targetNotes(song: Draft<Song>, c: Cursor, r: Range | null): Draft<Note>[] {
  const out: Draft<Note>[] = [];
  if (r) {
    forTargetBeats(song, c, r, (b) => out.push(...b.notes));
    return out;
  }
  if (s().picked.length) return pickedNotesAt(song).map((p) => p.note);
  const beat = cursorBeat(song as Song, c);
  const n = beat && noteOnString(beat, c.string);
  if (n) out.push(n as Draft<Note>);
  return out;
}

interface NoteAt {
  note: Draft<Note>;
  /** Where the note's beat is (its string is note.string). */
  at: Cursor;
}

/** Like targetNotes, with the position of each note's beat. */
function targetNotesAt(song: Draft<Song>, c: Cursor, r: Range | null): NoteAt[] {
  if (!r && s().picked.length) return pickedNotesAt(song);
  if (!r) {
    const beat = cursorBeat(song as Song, c);
    const n = beat && noteOnString(beat, c.string);
    return n ? [{ note: n as Draft<Note>, at: c }] : [];
  }
  const out: NoteAt[] = [];
  for (let t = r.track0; t <= r.track1; t++)
    forEachBeatInRange(song as Song, r, t, (b, bar, beat) => {
      for (const n of b.notes) out.push({ note: n as Draft<Note>, at: { ...c, track: t, bar, beat, voice: r.voice } });
    });
  return out;
}

function cursorBeatNotes(song: Draft<Song>, c: Cursor): NoteAt[] {
  return (cursorBeat(song as Song, c)?.notes ?? []).map((n) => ({ note: n as Draft<Note>, at: c }));
}

// ---------------------------------------------------------------------------------------
// Navigation

export function setCursor(c: Partial<Cursor>, extend = false) {
  const st = s();
  const next = clampCursor(st.song, { ...st.cursor, ...c });
  setState({ cursor: next, anchor: extend ? (st.anchor ?? st.cursor) : null, picked: [] });
}

const sameNote = (a: Cursor, b: Cursor) =>
  a.track === b.track && a.bar === b.bar && a.voice === b.voice && a.beat === b.beat && a.string === b.string;
const songOrder = (a: Cursor, b: Cursor) => a.track - b.track || a.bar - b.bar || a.beat - b.beat || a.string - b.string;

function noteAt(song: Song, p: Cursor): Note | undefined {
  const beat = cursorBeat(song, p);
  return beat && noteOnString(beat, p.string);
}

function pickedStatus(n: number) {
  status(n ? `${n} note${n > 1 ? 's' : ''} picked: note commands apply to ${n > 1 ? 'them' : 'it'} (Esc to clear)` : 'No notes picked');
}

/**
 * Ctrl+click: adds the note at `p` to the picked notes, or takes it out again. The first
 * Ctrl+click also picks the note under the cursor, like Ctrl+click in a list adds to the
 * item already chosen.
 */
export function togglePickedNote(p: Cursor) {
  const st = s();
  const at = clampCursor(st.song, p);
  if (!noteAt(st.song, at)) {
    // No note there: only the cursor moves.
    setState({ cursor: at, anchor: null });
    return;
  }
  let picked = st.picked;
  if (!picked.length && !st.anchor && noteAt(st.song, st.cursor) && !sameNote(st.cursor, at)) picked = [st.cursor];
  picked = picked.some((q) => sameNote(q, at)) ? picked.filter((q) => !sameNote(q, at)) : [...picked, at];
  picked = [...picked].sort(songOrder);
  setState({ cursor: at, anchor: null, picked });
  pickedStatus(picked.length);
}

/** Ctrl+drag: picks every note between two corners (beats from one to the other, strings between), added to `base`. */
export function pickNotesBetween(a: Cursor, b: Cursor, base: Cursor[]) {
  const st = s();
  const song = st.song;
  if (a.track !== b.track) return;
  const [from, to] = songOrder(a, b) <= 0 || (a.bar === b.bar && a.beat === b.beat) ? [a, b] : [b, a];
  const lo = Math.min(a.string, b.string);
  const hi = Math.max(a.string, b.string);
  const picked = [...base];
  for (let bar = from.bar; bar <= to.bar; bar++) {
    const beats = song.tracks[a.track].bars[bar]?.voices[a.voice]?.beats ?? [];
    const first = bar === from.bar ? from.beat : 0;
    const last = bar === to.bar ? Math.min(to.beat, beats.length - 1) : beats.length - 1;
    for (let beat = first; beat <= last; beat++)
      for (const n of beats[beat].notes) {
        const p = { track: a.track, bar, voice: a.voice, beat, string: n.string };
        if (n.string >= lo && n.string <= hi && !picked.some((q) => sameNote(q, p))) picked.push(p);
      }
  }
  picked.sort(songOrder);
  setState({ cursor: clampCursor(song, b), anchor: null, picked });
  pickedStatus(picked.length);
}

function canUseSlot(song: Song, c: Cursor): boolean {
  const beats = cursorBeats(song, c);
  if (beats.length === 0) return true;
  const v = song.tracks[c.track].bars[c.bar].voices[c.voice];
  return voiceFill(v, song.masterBars[c.bar]) === 'under';
}

export function moveBeat(dir: 1 | -1, extend = false) {
  const st = s();
  const { song } = st;
  const c = { ...st.cursor };
  const beats = cursorBeats(song, c);
  if (dir === 1) {
    if (c.beat < beats.length - 1) c.beat++;
    else if (c.beat === beats.length - 1 && canUseSlot(song, c) && !extend) c.beat = beats.length;
    else if (c.bar < song.masterBars.length - 1) {
      c.bar++;
      c.beat = 0;
    } else if (!extend && beats.length > 0) {
      // Past the end of the song: grow it, like Guitar Pro.
      edit('Append bar', (d) => {
        insertMasterBars(d, d.masterBars.length);
        return { ...c, bar: c.bar + 1, beat: 0 };
      });
      return;
    }
  } else {
    if (c.beat > 0) c.beat--;
    else if (c.bar > 0) {
      c.bar--;
      const prev = cursorBeats(song, c);
      c.beat = Math.max(0, prev.length - 1);
    }
  }
  setCursor(c, extend);
}

export function moveString(dir: 1 | -1, extend = false) {
  const st = s();
  const n = st.song.tracks[st.cursor.track].tuning.length;
  const string = (st.cursor.string + dir + n) % n;
  setCursor({ string }, extend);
}

export function moveBar(dir: 1 | -1, extend = false) {
  const st = s();
  const bar = Math.max(0, Math.min(st.song.masterBars.length - 1, st.cursor.bar + dir));
  setCursor({ bar, beat: 0 }, extend);
}

export function moveToBarEdge(end: boolean, extend = false) {
  const st = s();
  const beats = cursorBeats(st.song, st.cursor);
  setCursor({ beat: end ? Math.max(0, beats.length - 1) : 0 }, extend);
}

export function moveToSongEdge(end: boolean, extend = false) {
  const st = s();
  setCursor({ bar: end ? st.song.masterBars.length - 1 : 0, beat: 0 }, extend);
}

export function switchTrack(dir: 1 | -1) {
  const st = s();
  const track = Math.max(0, Math.min(st.song.tracks.length - 1, st.cursor.track + dir));
  setCursor({ track });
}

export function selectTrack(track: number) {
  setCursor({ track });
}

export function toggleVoice() {
  const st = s();
  setCursor({ voice: st.cursor.voice === 0 ? 1 : 0, beat: 0 });
  status(`Voice ${s().cursor.voice + 1}`);
}

export function selectAll() {
  const st = s();
  const lastBar = st.song.masterBars.length - 1;
  const beats = st.song.tracks[st.cursor.track].bars[lastBar].voices[st.cursor.voice]?.beats.length ?? 0;
  setState({
    picked: [],
    anchor: { ...st.cursor, bar: 0, beat: 0 },
    cursor: { ...st.cursor, bar: lastBar, beat: Math.max(0, beats - 1) },
  });
}

export function clearSelection() {
  setState({ anchor: null, picked: [] });
}

// ---------------------------------------------------------------------------------------
// Note entry

/** Hooks the app sets so editing stays independent of audio. */
export const editorHooks: { noteEntered: ((c: Cursor) => void) | null } = { noteEntered: null };

let lastDigit: { key: string; time: number; value: number } | null = null;

/** Types a fret digit at the cursor. Two digits typed quickly form a two-digit fret. */
export function typeDigit(digit: number) {
  const st = s();
  const c = st.cursor;
  const key = `${c.track}:${c.bar}:${c.voice}:${c.beat}:${c.string}`;
  const now = performance.now();
  let fret = digit;
  if (lastDigit && lastDigit.key === key && now - lastDigit.time < 700) {
    const combined = lastDigit.value * 10 + digit;
    if (combined <= MAX_FRET) fret = combined;
  }
  lastDigit = { key, time: now, value: fret };
  if (isDrums(st.song, c.track)) fret = 0;
  // Both digits of a two-digit fret are one undo step (same merge key within 700 ms).
  setFret(fret, `digit:${key}`);
}

/** Rhythm for a beat appended at the cursor's bar: the input length, shortened to fit the bar. */
function newRhythm(song: Song, c: Cursor, input: InputState) {
  const want = { duration: input.duration, dots: input.dots || undefined, tuplet: input.tuplet };
  return fitToBar(want, voiceOf(song, c.track, c.bar, c.voice) as Voice, song.masterBars[c.bar]);
}

export function setFret(fret: number, mergeKey?: string) {
  const { input } = s();
  edit(
    'Enter note',
    (song, c) => {
      const v = voiceOf(song as Song, c.track, c.bar, c.voice);
      if (c.beat >= v.beats.length) {
        v.beats.push({ ...newRhythm(song as Song, c, input), notes: [{ string: c.string, fret }] } as Beat);
        c.beat = v.beats.length - 1;
        reflowVoice(song as Song, c.track, c.voice, c.bar);
      } else {
        putNote(v.beats[c.beat], { string: c.string, fret });
        // Notes tied to this one (e.g. its continuation across the barline) sound the same fret.
        if (!isDrums(song as Song, c.track)) setTiedFrets(song as Song, c, c.string, fret);
      }
      return c;
    },
    { mergeKey: mergeKey ?? `fret:${Math.random()}` },
  );
  editorHooks.noteEntered?.(s().cursor);
}

/** Sets the fret of the notes tied after the note at `c` on `string`, up to the first untied one. */
function setTiedFrets(song: Song, c: Cursor, string: number, fret: number) {
  for (let bar = c.bar, beat = c.beat + 1; bar < song.masterBars.length; bar++, beat = 0) {
    const beats = song.tracks[c.track].bars[bar].voices[c.voice]?.beats ?? [];
    for (; beat < beats.length; beat++) {
      // A rest ends the tie; a beat with notes on other strings only is passed over.
      if (beats[beat].notes.length === 0) return;
      const n = noteOnString(beats[beat], string);
      if (!n) continue;
      if (!n.tie) return;
      n.fret = fret;
    }
  }
}

/** Removes the note under the cursor, or the selected beats' notes. */
export function deleteNotes() {
  const st = s();
  const r = selectionRange(st);
  if (r) {
    deleteSelection();
    return;
  }
  if (st.picked.length) {
    edit('Delete notes', (song) => {
      for (const { note, at } of pickedNotesAt(song)) {
        const beat = cursorBeat(song as Song, at) as Draft<Beat>;
        beat.notes.splice(beat.notes.indexOf(note), 1);
      }
    });
    return;
  }
  edit('Delete note', (song, c) => {
    const beat = cursorBeat(song as Song, c);
    if (!beat) return;
    const i = beat.notes.findIndex((n) => n.string === c.string);
    if (i >= 0) beat.notes.splice(i, 1);
    else if (beat.notes.length === 0) {
      // Deleting on a rest removes the rest.
      cursorBeats(song as Song, c).splice(c.beat, 1);
    }
  });
}

/** Removes the selected beats (whole bars are emptied). */
export function deleteSelection() {
  const st = s();
  const r = selectionRange(st);
  if (!r) return;
  edit('Delete selection', (song, c) => {
    for (let t = r.track0; t <= r.track1; t++) {
      for (let b = r.end.bar; b >= r.start.bar; b--) {
        const v = voiceOf(song as Song, t, b, r.voice);
        const from = b === r.start.bar ? r.start.beat : 0;
        const to = b === r.end.bar ? Math.min(r.end.beat, v.beats.length - 1) : v.beats.length - 1;
        if (to >= from) v.beats.splice(from, to - from + 1);
      }
    }
    return { ...c, bar: r.start.bar, beat: r.start.beat, track: r.track0 };
  });
}

export function deleteBeat() {
  if (selectionRange(s())) {
    deleteSelection();
    return;
  }
  edit('Delete beat', (song, c) => {
    const beats = cursorBeats(song as Song, c);
    if (c.beat < beats.length) beats.splice(c.beat, 1);
  });
}

export function insertBeat() {
  const { input } = s();
  edit('Insert beat', (song, c) => {
    const v = voiceOf(song as Song, c.track, c.bar, c.voice);
    v.beats.splice(Math.min(c.beat, v.beats.length), 0, {
      duration: input.duration,
      dots: input.dots || undefined,
      tuplet: input.tuplet,
      notes: [],
    } as Beat);
    reflowVoice(song as Song, c.track, c.voice, c.bar);
  });
}

/**
 * Calls fn for each bar of a selection, in every selected track, saying whether the selection
 * covers the whole bar (an empty bar always counts as covered).
 */
function forSelectedBars(song: Song, r: Range, fn: (track: number, bar: number, whole: boolean, from: number, to: number) => void) {
  for (let t = r.track0; t <= r.track1; t++)
    for (let bar = r.start.bar; bar <= r.end.bar; bar++) {
      const beats = voiceOf(song, t, bar, r.voice).beats;
      const from = bar === r.start.bar ? r.start.beat : 0;
      const to = bar === r.end.bar ? Math.min(r.end.beat, beats.length - 1) : beats.length - 1;
      fn(t, bar, beats.length === 0 || (from === 0 && to >= beats.length - 1), from, to);
    }
}

/**
 * The notes that R would replace with rests over the selection (none without a selection), and
 * in how many bars they are: the caller asks first when there are some. Rests do not count.
 */
export function notesUnderRests(): { notes: number; bars: number } {
  const st = s();
  const r = selectionRange(st);
  let notes = 0;
  const bars = new Set<string>();
  if (!r) return { notes, bars: 0 };
  forSelectedBars(st.song, r, (t, bar, whole, from, to) => {
    const beats = st.song.tracks[t].bars[bar].voices[r.voice]?.beats ?? [];
    for (let i = whole ? 0 : from; i <= (whole ? beats.length - 1 : to); i++) {
      if (!beats[i]?.notes.length) continue;
      notes += beats[i].notes.length;
      bars.add(`${t}:${bar}`);
    }
  });
  return { notes, bars: bars.size };
}

export function toggleRest() {
  const st = s();
  const { input } = st;
  const r = selectionRange(st);
  if (r) {
    // A selection: each whole bar becomes one bar-long rest; selected beats of a bar that is
    // only partly selected become rests.
    let bars = 0;
    edit(
      'Rests',
      (song) => {
        forSelectedBars(song as Song, r, (t, bar, whole, from, to) => {
          const v = voiceOf(song as Song, t, bar, r.voice);
          if (whole) {
            v.beats = [];
            fillWithRests(song as Song, t, bar, r.voice);
            bars++;
          } else for (let i = from; i <= to; i++) v.beats[i].notes = [];
        });
      },
      { keepSelection: true },
    );
    if (bars) status(`Rests: ${bars} whole bar${bars > 1 ? 's' : ''}`);
    return;
  }
  edit('Rest', (song, c) => {
    const v = voiceOf(song as Song, c.track, c.bar, c.voice);
    if (c.beat >= v.beats.length) {
      v.beats.push({ ...newRhythm(song as Song, c, input), notes: [] } as Beat);
      c.beat = v.beats.length - 1;
      reflowVoice(song as Song, c.track, c.voice, c.bar);
      // Move on so rests can be typed in a row.
      const beats = v.beats.length;
      if (voiceFill(v as Voice, (song as Song).masterBars[c.bar]) === 'under') c.beat = beats;
      return c;
    }
    v.beats[c.beat].notes = [];
  });
}

/** Fills the rest of the bar with rests; with a selection, every selected bar. */
export function fillBarWithRests() {
  const r = selectionRange(s());
  edit(
    'Fill with rests',
    (song, c) => {
      if (r) forSelectedBars(song as Song, r, (t, bar) => fillWithRests(song as Song, t, bar, r.voice));
      else fillWithRests(song as Song, c.track, c.bar, c.voice);
    },
    { keepSelection: !!r },
  );
}

// ---------------------------------------------------------------------------------------
// Durations

function applyToBeats(label: string, fn: (b: Draft<Beat>) => void) {
  const st = s();
  const r = selectionRange(st);
  edit(
    label,
    (song, c) => {
      const touched = new Map<number, Set<number>>();
      forTargetBeats(song, c, r, (b, t, bar) => {
        fn(b);
        let bars = touched.get(t);
        if (!bars) touched.set(t, (bars = new Set()));
        bars.add(bar);
      });
      // Push overflow into the next bars. Every changed bar is checked: a reflow stops at the
      // first bar that needs no change, which may come before a later edited bar.
      for (const [t, bars] of touched)
        for (const bar of [...bars].sort((a, b) => a - b)) reflowVoice(song as Song, t, r ? r.voice : c.voice, bar);
      return c;
    },
    { keepSelection: true },
  );
}

export function setDuration(d: DurationValue) {
  setState({ input: { ...s().input, duration: d } });
  if (s().anchor || cursorBeat(s().song, s().cursor)) applyToBeats('Duration', (b) => void (b.duration = d));
}

/**
 * One step longer, but never past the end of the bar: the notes after it are not pushed into
 * the next bar. When the step does not fit, the longest value that does; when nothing longer
 * fits, the note stays as it is.
 */
export function durationLonger() {
  const st = s();
  const r = selectionRange(st);
  if (!r && !st.picked.length && !cursorBeat(st.song, st.cursor)) {
    // The free place after the last beat: only the length for the next note changes.
    setState({ input: { ...st.input, duration: longer(st.input.duration) } });
    return;
  }
  let stuck = 0;
  let capped = 0;
  edit(
    'Longer',
    (song, c) => {
      const voice = r ? r.voice : c.voice;
      forTargetBeats(song, c, r, (b, t, bar) => {
        if (b.grace) return;
        const v = voiceOf(song as Song, t, bar, voice);
        const others = v.beats.reduce((sum, x) => (x === b ? sum : sum + beatTicks(x)), 0);
        const next = longerWithin(b, barTicks((song as Song).masterBars[bar]) - others);
        if (!next) {
          stuck++;
          return;
        }
        if (next.duration !== longer(b.duration) || next.dots !== b.dots) capped++;
        b.duration = next.duration;
        if (next.dots) b.dots = next.dots;
        else delete b.dots;
      });
    },
    { keepSelection: true },
  );
  const now = cursorBeat(s().song, s().cursor);
  if (now) setState({ input: { ...s().input, duration: now.duration } });
  if (stuck) status('No room in the bar for a longer note');
  else if (capped) status('As long as fits in the bar');
}

export function durationShorter() {
  const st = s();
  const b = cursorBeat(st.song, st.cursor);
  setDuration(shorter(b?.duration ?? st.input.duration));
}

export function toggleDot() {
  const st = s();
  const b = cursorBeat(st.song, st.cursor);
  const dots = ((b ? b.dots ?? 0 : st.input.dots) === 1 ? 0 : 1) as 0 | 1;
  setState({ input: { ...st.input, dots } });
  if (st.anchor || b) applyToBeats('Dot', (x) => void (dots ? (x.dots = 1) : delete x.dots));
}

export function setTuplet(t: [number, number] | undefined) {
  const st = s();
  setState({ input: { ...st.input, tuplet: t } });
  if (st.anchor || cursorBeat(st.song, st.cursor))
    applyToBeats(t ? `Tuplet ${t[0]}:${t[1]}` : 'No tuplet', (x) => void (t ? (x.tuplet = [t[0], t[1]]) : delete x.tuplet));
}

/**
 * On a normal beat: adds an empty grace note before it, with the cursor on it, so the
 * next digits give its fret. On a grace note: makes it a normal note again.
 */
export function graceNote() {
  const st = s();
  if (cursorBeat(st.song, st.cursor)?.grace) {
    applyToBeats('Normal note', (x) => void delete x.grace);
    return;
  }
  edit('Grace note', (song, c) => {
    const v = voiceOf(song as Song, c.track, c.bar, c.voice);
    const at = Math.min(c.beat, v.beats.length);
    v.beats.splice(at, 0, { duration: 16, grace: 'before', notes: [] });
    return { ...c, beat: at };
  });
}

/** Switches grace notes between "before the beat" and "on the beat". */
export function toggleGraceOnBeat() {
  const st = s();
  const b = cursorBeat(st.song, st.cursor);
  if (!b?.grace) {
    setState({ status: 'Not a grace note (Shift+G adds one)' });
    return;
  }
  const next = b.grace === 'on' ? 'before' : 'on';
  applyToBeats(next === 'on' ? 'Grace note on the beat' : 'Grace note before the beat', (x) => {
    if (x.grace) x.grace = next;
  });
}

export function toggleTriplet() {
  const st = s();
  const b = cursorBeat(st.song, st.cursor);
  const has = b ? !!b.tuplet : !!st.input.tuplet;
  setTuplet(has ? undefined : [3, 2]);
}

// ---------------------------------------------------------------------------------------
// Note effects

type NoteFlag = 'tie' | 'hammer' | 'dead' | 'ghost' | 'staccato' | 'palmMute' | 'letRing' | 'tap';

const FLAG_LABELS: Record<NoteFlag, string> = {
  tie: 'Tie',
  hammer: 'Hammer-on / pull-off',
  dead: 'Dead note',
  ghost: 'Ghost note',
  staccato: 'Staccato',
  palmMute: 'Palm mute',
  letRing: 'Let ring',
  tap: 'Tap',
};

export function toggleNoteFlag(flag: NoteFlag) {
  const st = s();
  const r = selectionRange(st);
  // Palm mute and let ring apply to the whole beat when no selection, like Guitar Pro.
  const wholeBeat = !r && !st.picked.length && (flag === 'palmMute' || flag === 'letRing');
  const ok = edit(
    FLAG_LABELS[flag],
    (song, c) => {
      const targets = wholeBeat ? cursorBeatNotes(song, c) : targetNotesAt(song, c, r);
      if (!targets.length) return;
      const on = !targets.every(({ note }) => note[flag]);
      // In song order, so a run of tied notes takes the fret along.
      for (const { note, at } of targets) {
        if (on) note[flag] = true;
        else delete note[flag];
        if (flag === 'tie' && on) {
          // A tied note repeats the fret of the previous note on its string.
          const prev = previousNoteOnString(song as Song, { ...at, string: note.string });
          if (prev) note.fret = prev.fret;
        }
      }
    },
    { keepSelection: true },
  );
  if (!ok) status('No note under the cursor');
}

function previousNoteOnString(song: Song, c: Cursor): Note | undefined {
  let bar = c.bar;
  let beat = c.beat - 1;
  while (bar >= 0) {
    const beats = song.tracks[c.track].bars[bar].voices[c.voice]?.beats ?? [];
    if (beat < 0) beat = beats.length - 1;
    for (; beat >= 0; beat--) {
      const n = beats[beat] && noteOnString(beats[beat], c.string);
      if (n) return n;
    }
    bar--;
    beat = -1;
  }
  return undefined;
}

function setNoteProp<K extends keyof Note>(label: string, key: K, value: Note[K] | undefined, toggle = true) {
  const st = s();
  const r = selectionRange(st);
  const ok = edit(
    label,
    (song, c) => {
      const notes = targetNotes(song, c, r);
      if (!notes.length) return;
      const allSame = notes.every((n) => n[key] === value);
      for (const n of notes) {
        if ((toggle && allSame) || value === undefined) delete n[key];
        else (n as Note)[key] = value as Note[K];
      }
    },
    { keepSelection: true },
  );
  if (!ok) status('No note under the cursor');
}

export const toggleVibrato = () => setNoteProp('Vibrato', 'vibrato', 'slight');
export const toggleWideVibrato = () => setNoteProp('Wide vibrato', 'vibrato', 'wide');
export const toggleAccent = () => setNoteProp('Accent', 'accent', 'normal');
export const toggleHeavyAccent = () => setNoteProp('Heavy accent', 'accent', 'heavy');
export const toggleHarmonic = (kind: Note['harmonic'] = 'natural') => setNoteProp('Harmonic', 'harmonic', kind);
export const setSlideOut = (v: Note['slideOut']) => setNoteProp('Slide', 'slideOut', v);
export const setSlideIn = (v: Note['slideIn']) => setNoteProp('Slide in', 'slideIn', v);
export const setBend = (b: Note['bend']) => setNoteProp('Bend', 'bend', b, false);
export const setTrill = (fret: number | undefined) => setNoteProp('Trill', 'trill', fret, false);

/**
 * S cycles: none -> legato slide -> shift slide -> slide out down -> slide out up -> none.
 * Legato comes first: the target note is not picked again, which is what a plain slide means.
 * A shift slide picks the target note again.
 */
export function cycleSlide() {
  const st = s();
  const n = cursorBeat(st.song, st.cursor)?.notes.find((x) => x.string === st.cursor.string);
  const order: (Note['slideOut'] | undefined)[] = [undefined, 'legato', 'shift', 'down', 'up'];
  const next = order[(order.indexOf(n?.slideOut) + 1) % order.length];
  setNoteProp('Slide', 'slideOut', next, false);
}

/** I cycles the slide into the note: none -> from below -> from above -> none. */
export function cycleSlideIn() {
  const st = s();
  const n = cursorBeat(st.song, st.cursor)?.notes.find((x) => x.string === st.cursor.string);
  const order: (Note['slideIn'] | undefined)[] = [undefined, 'below', 'above'];
  const next = order[(order.indexOf(n?.slideIn) + 1) % order.length];
  setNoteProp(next === 'below' ? 'Slide in from below' : next === 'above' ? 'Slide in from above' : 'No slide in', 'slideIn', next, false);
}

// ---------------------------------------------------------------------------------------
// Beat properties

function setBeatProp<K extends keyof Beat>(label: string, key: K, value: Beat[K] | undefined, toggle = true) {
  const st = s();
  const r = selectionRange(st);
  edit(
    label,
    (song, c) => {
      const beats: Draft<Beat>[] = [];
      forTargetBeats(song, c, r, (b) => beats.push(b));
      const allSame = beats.every((b) => b[key] === value);
      for (const b of beats) {
        if ((toggle && allSame) || value === undefined || value === '') delete b[key];
        else (b as Beat)[key] = value as Beat[K];
      }
    },
    { keepSelection: true },
  );
}

export const setBeatText = (t: string) => setBeatProp('Text', 'text', t, false);
export const setChordName = (t: string) => setBeatProp('Chord', 'chord', t, false);

/**
 * Names the chord on the selected beats (or the cursor beat) and sets the track's diagram for
 * that name: a shape, null for no diagram, or undefined to keep the one there is. With
 * writeNotes the shape's notes replace the notes of the cursor beat.
 */
export function setChord(name: string, shape: ChordShape | null | undefined, writeNotes = false) {
  const st = s();
  const r = selectionRange(st);
  const { input } = st;
  name = name.trim();
  edit(
    'Chord',
    (song, c) => {
      // At the end of the voice: a new beat of the input length, as entering a fret makes.
      const v = voiceOf(song as Song, c.track, c.bar, c.voice);
      let added = false;
      if (!r && name && c.beat >= v.beats.length) {
        v.beats.push({ ...newRhythm(song as Song, c, input), notes: [] } as Beat);
        c = { ...c, beat: v.beats.length - 1 };
        added = true;
      }
      forTargetBeats(song, c, r, (b) => {
        if (name) b.chord = name;
        else delete b.chord;
      });
      const track = song.tracks[c.track];
      if (!name || track.kind === 'drums' || shape === undefined) {
        if (added) reflowVoice(song as Song, c.track, c.voice, c.bar);
        return c;
      }
      if (shape && shape.frets.length === track.tuning.length) track.chords = { ...track.chords, [name]: { frets: [...shape.frets], firstFret: shape.firstFret ?? 1 } };
      else if (shape === null && track.chords?.[name]) {
        delete track.chords[name];
        if (!Object.keys(track.chords).length) delete track.chords;
      }
      const beat = cursorBeat(song as Song, c) as Draft<Beat> | undefined;
      if (writeNotes && shape && beat) {
        beat.notes = shape.frets.flatMap((fret, string) => (fret >= 0 ? [{ string, fret }] : []));
      }
      if (added) reflowVoice(song as Song, c.track, c.voice, c.bar);
      return c;
    },
    { keepSelection: true },
  );
  // Hear the chord that was written.
  if (writeNotes && shape) editorHooks.noteEntered?.(s().cursor);
}
export const setDynamics = (d: Dynamic | undefined) => setBeatProp('Dynamics', 'dynamics', d, false);
export const toggleStrum = (dir: 'up' | 'down') => setBeatProp('Strum', 'strum', dir);
export const togglePick = (dir: 'up' | 'down') => setBeatProp('Pick stroke', 'pick', dir);
export const toggleBeatTechnique = (t: Beat['technique']) => setBeatProp('Technique', 'technique', t);
export const toggleTremolo = (v: Beat['tremolo']) => setBeatProp('Tremolo picking', 'tremolo', v);
export const toggleFadeIn = () => setBeatProp('Volume swell', 'fadeIn', true);
export const toggleFermata = () => setBeatProp('Fermata', 'fermata', 'medium');
export const setWhammy = (w: Beat['whammy']) => setBeatProp('Whammy bar', 'whammy', w, false);
/** Crescendo / decrescendo over the selected beats (or the cursor beat); again to remove. */
export const toggleHairpin = (h: NonNullable<Beat['hairpin']>) => setBeatProp(h === 'cresc' ? 'Crescendo' : 'Decrescendo', 'hairpin', h);
export const setRasgueado = (r: Beat['rasgueado']) => setBeatProp('Rasgueado', 'rasgueado', r, false);
export const setLeftFinger = (f: Note['leftFinger']) => setNoteProp('Fingering', 'leftFinger', f, false);
export const setRightFinger = (f: Note['rightFinger']) => setNoteProp('Fingering', 'rightFinger', f, false);

// ---------------------------------------------------------------------------------------
// Pitch

/** Moves the note under the cursor to the neighbouring string, keeping its pitch. */
export function moveNoteString(dir: 1 | -1) {
  const st = s();
  if (isDrums(st.song, st.cursor.track)) return;
  let moved = false;
  edit('Move to other string', (song, c) => {
    const track = song.tracks[c.track];
    const beat = cursorBeat(song as Song, c);
    const n = beat && noteOnString(beat, c.string);
    const target = c.string + dir;
    if (!beat || !n || target < 0 || target >= track.tuning.length) return;
    if (noteOnString(beat, target)) return;
    const pitch = track.tuning[c.string] + n.fret;
    const fret = pitch - track.tuning[target];
    if (fret < 0 || fret > MAX_FRET) return;
    n.string = target;
    n.fret = fret;
    beat.notes.sort((a, b) => a.string - b.string);
    moved = true;
    return { ...c, string: target };
  });
  if (!moved) status('The note does not fit on that string');
}

export function transpose(semitones: number) {
  const st = s();
  const r = selectionRange(st);
  let failed = 0;
  edit(
    semitones > 0 ? 'Transpose up' : 'Transpose down',
    (song, c) => {
      const beats: { beat: Draft<Beat>; track: Track }[] = [];
      const picked = r ? [] : st.picked;
      if (r || picked.length) forTargetBeats(song, c, r, (b, t) => beats.push({ beat: b, track: song.tracks[t] as Track }));
      else {
        const b = cursorBeat(song as Song, c);
        if (b) beats.push({ beat: b as Draft<Beat>, track: song.tracks[c.track] as Track });
      }
      for (const { beat, track } of beats) {
        if (track.kind === 'drums') continue;
        // Picked notes: only those of this beat. Cursor: the note on its string.
        const pickedHere = picked.length ? pickedNotesAt(song).filter((p) => cursorBeat(song as Song, p.at) === beat).map((p) => p.note) : null;
        const only = r || pickedHere ? null : c.string;
        const notes = beat.notes.filter((n) => (pickedHere ? pickedHere.includes(n) : only === null || n.string === only));
        for (const n of notes) {
          const fret = n.fret + semitones;
          if (fret >= 0 && fret <= MAX_FRET) {
            n.fret = fret;
            continue;
          }
          // Move to another string if the fret goes out of range.
          const pitch = track.tuning[n.string] + n.fret + semitones;
          const others = beat.notes.filter((o) => o !== n).map((o) => o.string);
          const free = track.tuning.map((_, i) => i).filter((i) => !others.includes(i));
          const placed = placePitches(free.map((i) => track.tuning[i]), [pitch], [], n.fret)[0];
          if (placed) {
            n.string = free[placed.string];
            n.fret = placed.fret;
          } else failed++;
        }
        beat.notes.sort((a, b) => a.string - b.string);
      }
    },
    { keepSelection: true },
  );
  if (failed) status(`${failed} note(s) could not be transposed`);
}

// ---------------------------------------------------------------------------------------
// Bars

export function insertBarBefore() {
  edit('Insert bar', (song, c) => {
    insertMasterBars(song as Song, c.bar, 1, song.masterBars[c.bar] as MasterBar);
    return { ...c, beat: 0 };
  });
}

export function appendBar() {
  edit('Append bar', (song, c) => {
    insertMasterBars(song as Song, song.masterBars.length);
    return { ...c, bar: song.masterBars.length - 1, beat: 0 };
  });
}

export function deleteBars() {
  const st = s();
  const r = selectionRange(st);
  const from = r ? r.start.bar : st.cursor.bar;
  const to = r ? r.end.bar : st.cursor.bar;
  edit(to > from ? `Delete ${to - from + 1} bars` : 'Delete bar', (song, c) => {
    deleteMasterBars(song as Song, from, to - from + 1);
    return { ...c, bar: Math.min(from, song.masterBars.length - 1), beat: 0 };
  });
}

/** Clears the bars (all tracks) in the selection or at the cursor without removing them. */
export function clearBars() {
  const st = s();
  const r = selectionRange(st);
  const from = r ? r.start.bar : st.cursor.bar;
  const to = r ? r.end.bar : st.cursor.bar;
  edit('Clear bars', (song) => {
    for (const t of song.tracks) for (let b = from; b <= to; b++) t.bars[b] = emptyBar();
  });
}

/**
 * Patches master bars from..to inside an edit. Empty values (undefined, '', false, [], 0
 * for repeatEnd) remove the property. Time and key signature changes carry forward until
 * the next bar that already had a different signature.
 */
function patchMasterBars(song: Draft<Song>, before: Song, patchIn: Partial<MasterBar>, from: number, to: number) {
  const patch = { ...patchIn };
  if (patch.num !== undefined) patch.num = clampTimeNum(patch.num, before.masterBars[from].num);
  if (patch.den !== undefined) patch.den = clampTimeDen(patch.den, before.masterBars[from].den);
  if (patch.tempo) patch.tempo = clampTempo(patch.tempo, before.tempo);
  for (let b = from; b <= to; b++) {
    const mb = song.masterBars[b];
    for (const [k, v] of Object.entries(patch) as [keyof MasterBar, unknown][]) {
      const empty = v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && v.length === 0);
      if (empty || (k === 'repeatEnd' && Number(v) < 2)) delete mb[k];
      else (mb as Record<string, unknown>)[k] = v;
    }
  }
  const old = before.masterBars[from];
  if (patch.num !== undefined || patch.den !== undefined) {
    for (let b = to + 1; b < song.masterBars.length; b++) {
      const prevOld = before.masterBars[b];
      if (prevOld.num !== old.num || prevOld.den !== old.den) break;
      if (patch.num !== undefined) song.masterBars[b].num = patch.num;
      if (patch.den !== undefined) song.masterBars[b].den = patch.den;
    }
  }
  if ('tripletFeel' in patch) {
    // Swing carries on until a bar that had another feel.
    for (let b = to + 1; b < song.masterBars.length; b++) {
      if (before.masterBars[b].tripletFeel !== old.tripletFeel) break;
      if (patch.tripletFeel) song.masterBars[b].tripletFeel = patch.tripletFeel;
      else delete song.masterBars[b].tripletFeel;
    }
  }
  if (patch.key !== undefined || patch.minor !== undefined) {
    for (let b = to + 1; b < song.masterBars.length; b++) {
      const prevOld = before.masterBars[b];
      if (prevOld.key !== old.key || !!prevOld.minor !== !!old.minor) break;
      song.masterBars[b].key = song.masterBars[from].key;
      if (song.masterBars[from].minor) song.masterBars[b].minor = true;
      else delete song.masterBars[b].minor;
    }
  }
}

export function updateMasterBars(label: string, patch: Partial<MasterBar>, fromBar?: number, toBar?: number) {
  const st = s();
  const r = selectionRange(st);
  const from = fromBar ?? (r ? r.start.bar : st.cursor.bar);
  const to = toBar ?? (r ? r.end.bar : st.cursor.bar);
  edit(label, (song) => patchMasterBars(song, st.song, patch, from, to), { keepSelection: true });
}

export interface BarProperties {
  from: number;
  to: number;
  /** Applied to every bar of the range. */
  all: Partial<MasterBar>;
  /** Applied to the first bar (repeat start, endings, section, tempo). */
  first: Partial<MasterBar>;
  /** Applied to the last bar (repeat end, double bar). */
  last: Partial<MasterBar>;
  songTempo?: number;
}

/** The bar dialog's changes as a single undo step. */
export function setBarProperties(p: BarProperties) {
  const st = s();
  edit(
    'Bar properties',
    (song) => {
      patchMasterBars(song, st.song, p.all, p.from, p.to);
      patchMasterBars(song, st.song, p.first, p.from, p.from);
      patchMasterBars(song, st.song, p.last, p.to, p.to);
      if (p.songTempo) song.tempo = clampTempo(p.songTempo, song.tempo);
    },
    { keepSelection: true },
  );
}

export function toggleRepeatStart() {
  const st = s();
  const r = selectionRange(st);
  const bar = r ? r.start.bar : st.cursor.bar;
  updateMasterBars('Repeat start', { repeatStart: !st.song.masterBars[bar].repeatStart }, bar, bar);
}

export function toggleRepeatEnd() {
  const st = s();
  const r = selectionRange(st);
  const bar = r ? r.end.bar : st.cursor.bar;
  const has = (st.song.masterBars[bar].repeatEnd ?? 0) > 1;
  updateMasterBars('Repeat end', { repeatEnd: has ? 0 : 2 }, bar, bar);
}

export function toggleDoubleBar() {
  const st = s();
  updateMasterBars('Double bar', { doubleBar: !st.song.masterBars[st.cursor.bar].doubleBar });
}

/** Enter: the bar at the cursor starts a new line (or no longer does). */
export function toggleLineBreak() {
  const st = s();
  const bar = st.cursor.bar;
  if (bar === 0) {
    setState({ status: 'The first bar always starts a line' });
    return;
  }
  const on = !st.song.masterBars[bar].lineBreak;
  updateMasterBars('Line break', on ? { lineBreak: true, noBreak: undefined } : { lineBreak: undefined }, bar, bar);
  setState({ status: on ? `Bar ${bar + 1} starts a new line` : `Line break before bar ${bar + 1} removed` });
}

/**
 * Shift+Enter: the bar at the cursor stays on the line of the bar before it (or no longer does).
 * With bars selected, they all stay on one line.
 */
export function toggleNoBreak() {
  const st = s();
  const r = selectionRange(st);
  const to = r ? r.end.bar : st.cursor.bar;
  const from = r && r.end.bar > r.start.bar ? r.start.bar + 1 : to;
  if (from === 0) {
    setState({ status: 'The first bar always starts a line' });
    return;
  }
  let on = false;
  for (let b = from; b <= to; b++) if (!st.song.masterBars[b].noBreak) on = true;
  updateMasterBars('Keep on line', on ? { noBreak: true, lineBreak: undefined } : { noBreak: undefined }, from, to);
  const bars = from === to ? `Bar ${to + 1}` : `Bars ${from}–${to + 1}`;
  setState({
    status: on
      ? from === to
        ? `Bar ${to + 1} stays on the line of bar ${to}`
        : `${bars} stay on one line`
      : `${bars} can start a new line again`,
  });
}

export function setSection(name: string) {
  const st = s();
  updateMasterBars('Section', { section: name.trim() || undefined }, st.cursor.bar, st.cursor.bar);
}

// ---------------------------------------------------------------------------------------
// Tracks

export function addTrack(opts: NewTrackOptions) {
  edit('Add track', (song, c) => {
    song.tracks.push(newTrack(opts, song.masterBars.length, song.tracks.length));
    return { ...c, track: song.tracks.length - 1, beat: 0, string: 0 };
  });
}

export function deleteTrack(index: number) {
  const st = s();
  if (st.song.tracks.length <= 1) {
    status('A song needs at least one track');
    return;
  }
  edit('Delete track', (song, c) => {
    song.tracks.splice(index, 1);
    return { ...c, track: Math.min(c.track, song.tracks.length - 1) };
  });
}

export function duplicateTrack(index: number) {
  edit('Duplicate track', (song, c) => {
    const copy = JSON.parse(JSON.stringify(song.tracks[index])) as Track;
    copy.id = `${copy.id}-copy${Date.now().toString(36)}`;
    copy.name = `${copy.name} (copy)`;
    song.tracks.splice(index + 1, 0, copy);
    return { ...c, track: index + 1 };
  });
}

export function moveTrack(index: number, dir: 1 | -1) {
  const to = index + dir;
  if (to < 0 || to >= s().song.tracks.length) return;
  edit('Move track', (song, c) => {
    const [t] = song.tracks.splice(index, 1);
    song.tracks.splice(to, 0, t);
    return { ...c, track: c.track === index ? to : c.track === to ? index : c.track };
  });
}

export type TrackPatch = Partial<
  Pick<Track, 'name' | 'program' | 'volume' | 'pan' | 'mute' | 'solo' | 'color' | 'view' | 'capo' | 'reverb' | 'delay' | 'delayTime' | 'eq' | 'double' | 'drive' | 'ringOut'>
>;

export function updateTrack(index: number, patch: TrackPatch, label = 'Track settings', mergeKey?: string) {
  edit(
    label,
    (song) => {
      const p = { ...patch };
      if (p.capo !== undefined) p.capo = clampCapo(p.capo, song.tracks[index].capo);
      Object.assign(song.tracks[index], p);
    },
    { mergeKey, mergeMs: 1500, keepSelection: true },
  );
}

/** Replaces a track's lyrics (empty verses are dropped). */
export function setLyrics(index: number, verses: LyricsVerse[]) {
  edit(
    'Lyrics',
    (song) => {
      const last = song.masterBars.length - 1;
      const clean = verses
        .filter((v) => v.text.trim())
        .map((v) => ({ startBar: Math.max(0, Math.min(last, Math.round(v.startBar) || 0)), text: v.text }));
      if (clean.length) song.tracks[index].lyrics = clean;
      else delete song.tracks[index].lyrics;
    },
    { keepSelection: true },
  );
}

/**
 * Changes a track's tuning (and possibly string count). With keepPitches, every note is
 * re-fretted to sound the same; notes that cannot be placed are reported.
 */
export function retuneTrack(index: number, tuning: number[], tuningName: string | undefined, keepPitches: boolean) {
  let lost = 0;
  edit('Change tuning', (song, c) => {
    const track = song.tracks[index];
    const old = [...track.tuning];
    track.tuning = tuning.map((p, i) => clampPitch(p, old[i] ?? 40));
    if (tuningName) track.tuningName = tuningName;
    else delete track.tuningName;
    for (const bar of track.bars)
      for (const v of bar.voices)
        for (const beat of v.beats) {
          if (keepPitches) {
            const pitches = beat.notes.map((n) => old[n.string] + n.fret);
            const placed = placePitches(
              tuning,
              pitches,
              beat.notes.map((n) => (n.string < tuning.length ? n.string : undefined)),
            );
            const kept: Note[] = [];
            beat.notes.forEach((n, i) => {
              const p = placed[i];
              if (p) kept.push({ ...(n as Note), string: p.string, fret: p.fret });
              else lost++;
            });
            beat.notes = kept.sort((a, b) => a.string - b.string);
          } else {
            const before = beat.notes.length;
            beat.notes = beat.notes.filter((n) => n.string < tuning.length);
            lost += before - beat.notes.length;
          }
        }
    // Diagrams change like the notes do; one that no longer fits the strings is dropped.
    for (const [name, shape] of Object.entries(track.chords ?? {})) {
      let frets: number[] | null = shape.frets.length === tuning.length ? [...shape.frets] : null;
      if (keepPitches) {
        const played = shape.frets.map((f, s) => ({ f, s })).filter((x) => x.f >= 0);
        const placed = placePitches(
          tuning,
          played.map((x) => old[x.s] + x.f),
          played.map((x) => (x.s < tuning.length ? x.s : undefined)),
        );
        frets = placed.every((p) => p) ? new Array<number>(tuning.length).fill(-1) : null;
        placed.forEach((p) => {
          if (p && frets) frets[p.string] = p.fret;
        });
      }
      if (frets) track.chords![name] = withFirstFret(frets);
      else delete track.chords![name];
    }
    if (track.chords && !Object.keys(track.chords).length) delete track.chords;
    return { ...c, string: Math.min(c.string, tuning.length - 1) };
  });
  if (lost) status(`${lost} note(s) could not be kept with the new tuning and were removed`);
}

/** Applies a staff view to all tracks (drums keep notation). */
export function setStaffView(view: StaffView) {
  edit('Staff view', (song) => {
    for (const t of song.tracks) t.view = t.kind === 'drums' ? 'score' : view;
  });
}

// ---------------------------------------------------------------------------------------
// Song

export function updateMeta(meta: Partial<SongMeta>, tempo?: number, swing?: MasterBar['tripletFeel'] | '') {
  const st = s();
  edit('Song properties', (song) => {
    Object.assign(song.meta, meta);
    if (tempo) song.tempo = clampTempo(tempo, song.tempo);
    if (swing !== undefined && (swing || undefined) !== st.song.masterBars[0].tripletFeel)
      patchMasterBars(song, st.song, { tripletFeel: swing || undefined }, 0, 0);
  });
}

/** Swing on or off, from the bar with the cursor (or the first selected bar) until the feel changes. */
export function toggleSwing() {
  const st = s();
  const r = selectionRange(st);
  const bar = r ? r.start.bar : st.cursor.bar;
  const on = !st.song.masterBars[bar].tripletFeel;
  updateMasterBars('Swing', { tripletFeel: on ? '8th' : undefined }, bar, bar);
  setState({ status: on ? `Swing 8ths from bar ${bar + 1}` : `Straight from bar ${bar + 1}` });
}

/** Total length of a voice compared with its bar, used by the status bar. */
export function barStatus(song: Song, c: Cursor): string {
  const mb = song.masterBars[c.bar];
  const v = song.tracks[c.track].bars[c.bar].voices[c.voice];
  if (!v) return '';
  const fill = voiceFill(v, mb);
  return fill === 'under' ? 'Bar incomplete' : fill === 'over' ? 'Bar too long' : '';
}
