/**
 * Low-level song operations. They mutate the song passed in (an immer draft inside
 * edit()) and keep the invariant: every track has one bar per master bar.
 */
import { TICK_EPS, barTicks, beatTicks, ticksToDurations } from '../model/durations';
import { emptyBar, newMasterBar } from '../model/factory';
import type { Bar, Beat, MasterBar, Note, Song, Voice } from '../model/types';

export function voiceOf(song: Song, track: number, bar: number, voice: number): Voice {
  const b = song.tracks[track].bars[bar];
  while (b.voices.length <= voice) b.voices.push({ beats: [] });
  return b.voices[voice];
}

export function insertMasterBars(song: Song, index: number, count = 1, template?: MasterBar) {
  // Only the first bar can be a pickup.
  if (index === 0 && count > 0) delete song.masterBars[0]?.pickup;
  for (let i = 0; i < count; i++) {
    const prev = template ?? song.masterBars[Math.min(index, song.masterBars.length) - 1] ?? song.masterBars[0];
    const mb = newMasterBar(prev);
    song.masterBars.splice(index + i, 0, mb);
    for (const t of song.tracks) t.bars.splice(index + i, 0, emptyBar());
  }
  // Lyrics keep starting on the same music.
  for (const t of song.tracks) for (const v of t.lyrics ?? []) if (v.startBar >= index) v.startBar += count;
}

export function ensureBarCount(song: Song, count: number) {
  if (song.masterBars.length < count) insertMasterBars(song, song.masterBars.length, count - song.masterBars.length);
}

export function deleteMasterBars(song: Song, index: number, count = 1) {
  const n = Math.min(count, song.masterBars.length - index);
  if (n <= 0) return;
  // Deleting every bar leaves one empty bar with the first bar's time and key signature.
  if (song.masterBars.length - n < 1) {
    const first = song.masterBars[0];
    const mb = newMasterBar(first);
    if (first.tempo) mb.tempo = first.tempo;
    song.masterBars.splice(0, song.masterBars.length, mb);
    for (const t of song.tracks) t.bars.splice(0, t.bars.length, emptyBar());
    return;
  }
  // The last tempo change among the deleted bars still applies to the next remaining bar.
  const after = song.masterBars[index + n];
  let tempo: number | undefined;
  for (let b = index; b < index + n; b++) tempo = song.masterBars[b].tempo ?? tempo;
  if (after && tempo && !after.tempo) after.tempo = tempo;
  song.masterBars.splice(index, n);
  for (const t of song.tracks) t.bars.splice(index, n);
  const last = song.masterBars.length - 1;
  for (const t of song.tracks)
    for (const v of t.lyrics ?? []) v.startBar = Math.min(last, v.startBar >= index + n ? v.startBar - n : Math.min(v.startBar, index));
}

export function noteOnString(beat: Beat, string: number): Note | undefined {
  return beat.notes.find((n) => n.string === string);
}

/** Sets (or replaces) the note on a string, keeping notes sorted by string. */
export function putNote(beat: Beat, note: Note) {
  const i = beat.notes.findIndex((n) => n.string === note.string);
  if (i >= 0) beat.notes[i] = { ...beat.notes[i], ...note, tie: note.tie };
  else {
    beat.notes.push(note);
    beat.notes.sort((a, b) => a.string - b.string);
  }
}

function cloneBeat(b: Beat): Beat {
  return JSON.parse(JSON.stringify(b));
}

/**
 * Splits a beat into pieces that sum to `first` ticks and the rest; notes in later
 * pieces are tied. Returns null if the beat cannot be split (tuplets).
 */
function splitBeat(beat: Beat, firstTicks: number): [Beat[], Beat[]] | null {
  if (beat.tuplet) return null;
  const total = beatTicks(beat);
  const make = (ticks: number, tied: boolean): Beat[] =>
    ticksToDurations(ticks).map((d) => {
      const b = cloneBeat(beat);
      b.duration = d.duration;
      b.dots = d.dots;
      if (tied) {
        delete b.text;
        delete b.chord;
        delete b.dynamics;
        delete b.strum;
        delete b.pick;
        for (const n of b.notes) {
          n.tie = true;
          delete n.slideIn;
          delete n.bend;
          delete n.accent;
        }
      }
      return b;
    });
  const a = make(firstTicks, false);
  const b = make(total - firstTicks, true);
  // Legato effects (hammer-on, slide out) belong to the last piece.
  for (const n of a.flatMap((x) => x.notes)) {
    delete n.hammer;
    delete n.slideOut;
  }
  for (let i = 1; i < a.length; i++) for (const n of a[i].notes) n.tie = true;
  if (beat.notes.length && b.length) {
    const last = b[b.length - 1];
    for (const n of last.notes) {
      const orig = beat.notes.find((o) => o.string === n.string);
      if (orig?.hammer) n.hammer = true;
      if (orig?.slideOut) n.slideOut = orig.slideOut;
    }
  }
  return [a, b];
}

/**
 * Pushes overflowing beats of one voice into the following bars (splitting with ties
 * across barlines), starting at `fromBar`. Stops as soon as nothing carries over.
 * Appends bars at the end of the song when needed.
 */
export function reflowVoice(song: Song, track: number, voiceIdx: number, fromBar: number) {
  let carry: Beat[] = [];
  for (let bi = fromBar; bi < song.masterBars.length || carry.length; bi++) {
    if (bi >= song.masterBars.length) insertMasterBars(song, song.masterBars.length);
    const voice = voiceOf(song, track, bi, voiceIdx);
    const queue = [...carry, ...voice.beats.map((b) => b)];
    const cap = barTicks(song.masterBars[bi]);
    const kept: Beat[] = [];
    let used = 0;
    carry = [];
    let i = 0;
    for (; i < queue.length; i++) {
      const t = beatTicks(queue[i]);
      if (used + t <= cap + TICK_EPS) {
        kept.push(queue[i]);
        used += t;
        continue;
      }
      const room = cap - used;
      if (room > TICK_EPS) {
        const parts = splitBeat(queue[i], room);
        if (parts) {
          kept.push(...parts[0]);
          carry.push(...parts[1]);
          i++;
        } else if (used < TICK_EPS) {
          // A beat that cannot be split (a tuplet) and is longer than a whole bar would be
          // carried on forever. Keep it here; the bar is then marked as too long.
          kept.push(queue[i]);
          used += t;
          i++;
        }
      }
      break;
    }
    // Grace notes go to the next bar with the note they lead into.
    if (i < queue.length)
      while (i > 0 && queue[i - 1].grace && kept[kept.length - 1] === queue[i - 1]) {
        kept.pop();
        i--;
      }
    carry.push(...queue.slice(i));
    // Unchanged bar and nothing left over: done.
    if (carry.length === 0 && kept.length === voice.beats.length && kept.every((b, k) => b === voice.beats[k])) return;
    // Clone: beats may come from another bar's draft.
    voice.beats = kept.map(cloneBeat);
    if (carry.length === 0) return;
  }
}

/** Fills the remainder of a voice in a bar with rests. */
export function fillWithRests(song: Song, track: number, bar: number, voice: number) {
  const v = voiceOf(song, track, bar, voice);
  const have = v.beats.reduce((s, b) => s + beatTicks(b), 0);
  const want = barTicks(song.masterBars[bar]);
  if (have >= want - TICK_EPS) return;
  for (const d of ticksToDurations(Math.round(want - have))) v.beats.push({ duration: d.duration, dots: d.dots, notes: [] });
}

export function isBarEmpty(bar: Bar): boolean {
  return bar.voices.every((v) => v.beats.length === 0);
}
