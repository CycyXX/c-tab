import { MAX_FRET } from './pitch';
import type { ChordShape } from './types';

export type { ChordShape };

/**
 * Chord names, shapes and the chord finder. Works for any tuning: shapes are searched on
 * the strings, not taken from a fixed table.
 */


interface Quality {
  /** Suffix as written after the root, e.g. "m7". */
  suffix: string;
  /** Intervals in semitones above the root. */
  intervals: number[];
  /** Intervals that may be left out of a shape (the fifth of larger chords). */
  optional?: number[];
}

export const QUALITIES: Quality[] = [
  { suffix: '', intervals: [0, 4, 7] },
  { suffix: 'm', intervals: [0, 3, 7] },
  { suffix: '5', intervals: [0, 7] },
  { suffix: '7', intervals: [0, 4, 7, 10], optional: [7] },
  { suffix: 'maj7', intervals: [0, 4, 7, 11], optional: [7] },
  { suffix: 'm7', intervals: [0, 3, 7, 10], optional: [7] },
  { suffix: 'mMaj7', intervals: [0, 3, 7, 11], optional: [7] },
  { suffix: '6', intervals: [0, 4, 7, 9], optional: [7] },
  { suffix: 'm6', intervals: [0, 3, 7, 9], optional: [7] },
  { suffix: 'sus2', intervals: [0, 2, 7] },
  { suffix: 'sus4', intervals: [0, 5, 7] },
  { suffix: '7sus4', intervals: [0, 5, 7, 10], optional: [7] },
  { suffix: 'dim', intervals: [0, 3, 6] },
  { suffix: 'dim7', intervals: [0, 3, 6, 9] },
  { suffix: 'm7b5', intervals: [0, 3, 6, 10] },
  { suffix: 'aug', intervals: [0, 4, 8] },
  { suffix: 'add9', intervals: [0, 2, 4, 7], optional: [7] },
  { suffix: 'madd9', intervals: [0, 2, 3, 7], optional: [7] },
  { suffix: '9', intervals: [0, 2, 4, 7, 10], optional: [7] },
  { suffix: 'maj9', intervals: [0, 2, 4, 7, 11], optional: [7] },
  { suffix: 'm9', intervals: [0, 2, 3, 7, 10], optional: [7] },
  { suffix: '7b9', intervals: [0, 1, 4, 7, 10], optional: [7] },
  { suffix: '7#9', intervals: [0, 3, 4, 7, 10], optional: [7] },
  { suffix: '11', intervals: [0, 2, 5, 7, 10], optional: [2, 7] },
  { suffix: '13', intervals: [0, 2, 4, 7, 9, 10], optional: [2, 7] },
];

/** Other ways to write the suffixes above. */
const ALIASES: Record<string, string> = {
  maj: '',
  M: '',
  min: 'm',
  '-': 'm',
  M7: 'maj7',
  Maj7: 'maj7',
  'Δ': 'maj7',
  'Δ7': 'maj7',
  min7: 'm7',
  '-7': 'm7',
  mM7: 'mMaj7',
  'm(maj7)': 'mMaj7',
  sus: 'sus4',
  '°': 'dim',
  o: 'dim',
  '°7': 'dim7',
  o7: 'dim7',
  'ø': 'm7b5',
  'ø7': 'm7b5',
  'm7♭5': 'm7b5',
  '+': 'aug',
  '7+': 'aug',
  '2': 'sus2',
  '4': 'sus4',
  add2: 'add9',
  dom7: '7',
  '7♭9': '7b9',
  '7♯9': '7#9',
};

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** Root names as guitarists usually write them. */
const ROOT_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export interface ParsedChord {
  root: number;
  quality: Quality;
  /** Bass note of a slash chord (D/F#), as a pitch class. */
  bass?: number;
}

function parseNote(s: string): number | null {
  const m = /^([A-G])([#b♯♭]?)$/.exec(s);
  if (!m) return null;
  const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
  return (LETTERS[m[1]] + acc + 12) % 12;
}

/** "F#m7/E" → root F#, quality m7, bass E. Null when the name is not a chord C-Tab knows. */
export function parseChordName(name: string): ParsedChord | null {
  const m = /^([A-G][#b♯♭]?)(.*?)(?:\/([A-G][#b♯♭]?))?$/.exec(name.trim());
  if (!m) return null;
  const root = parseNote(m[1]);
  if (root === null) return null;
  const raw = m[2].replace(/^\((.*)\)$/, '$1');
  const suffix = ALIASES[raw] ?? raw;
  const quality = QUALITIES.find((q) => q.suffix === suffix);
  if (!quality) return null;
  const bass = m[3] ? parseNote(m[3]) : null;
  return bass === null || bass === root ? { root, quality } : { root, quality, bass };
}

export function chordName(c: ParsedChord): string {
  return `${ROOT_NAMES[c.root]}${c.quality.suffix}${c.bass !== undefined ? `/${ROOT_NAMES[c.bass]}` : ''}`;
}

const pc = (midi: number) => ((midi % 12) + 12) % 12;

/**
 * Names the chord made by these pitches (MIDI), or null. The lowest note decides between
 * equal readings (C6 and Am7 are the same notes), and becomes a slash bass otherwise.
 */
export function identifyChord(pitches: number[]): string | null {
  if (pitches.length < 2) return null;
  const pcs = new Set(pitches.map(pc));
  const bass = pc(Math.min(...pitches));
  let best: { c: ParsedChord; score: number } | null = null;
  for (const root of pcs) {
    for (const q of QUALITIES) {
      const want = new Set(q.intervals.map((i) => (root + i) % 12));
      const required = q.intervals.filter((i) => !q.optional?.includes(i)).map((i) => (root + i) % 12);
      if (![...pcs].every((p) => want.has(p)) || !required.every((p) => pcs.has(p))) continue;
      // Fewer missing notes, root in the bass, simpler chords first.
      const score = (want.size - pcs.size) * 4 + (root === bass ? 0 : 3) + q.intervals.length * 0.5;
      if (!best || score < best.score) best = { c: root === bass ? { root, quality: q } : { root, quality: q, bass }, score };
    }
  }
  return best ? chordName(best.c) : null;
}

/** Frets for a diagram: firstFret 1 when the shape fits the first four frets. */
export function withFirstFret(frets: number[]): ChordShape {
  const fretted = frets.filter((f) => f > 0);
  const max = fretted.length ? Math.max(...fretted) : 0;
  return { frets, firstFret: max <= 4 ? 1 : Math.min(...fretted) };
}

/** The shape of a beat's notes on a track (strings without a note are not played). */
export function shapeFromNotes(notes: { string: number; fret: number; dead?: boolean }[], stringCount: number): ChordShape | null {
  const frets = new Array<number>(stringCount).fill(-1);
  for (const n of notes) if (n.string >= 0 && n.string < stringCount && !n.dead) frets[n.string] = n.fret;
  return frets.some((f) => f >= 0) ? withFirstFret(frets) : null;
}

/** Whether two shapes are the same diagram. */
export function sameShape(a: ChordShape | undefined, b: ChordShape | undefined): boolean {
  return !!a && !!b && a.frets.length === b.frets.length && a.frets.every((f, i) => f === b.frets[i]);
}

/**
 * Playable shapes of a chord on a tuning (highest string first; frets counted from the capo),
 * easiest first. A shape spans at most four frets, needs at most four fingers (a barre counts
 * as one), and only leaves out strings at the edges.
 */
export function findVoicings(tuning: number[], capo: number, chord: ParsedChord, limit = 12): ChordShape[] {
  const n = tuning.length;
  const tones = new Set(chord.quality.intervals.map((i) => (chord.root + i) % 12));
  const required = chord.quality.intervals.filter((i) => !chord.quality.optional?.includes(i)).map((i) => (chord.root + i) % 12);
  if (chord.bass !== undefined) tones.add(chord.bass);
  const bassPc = chord.bass ?? chord.root;
  const minStrings = chord.quality.suffix === '5' ? 2 : Math.min(n, n >= 6 ? 4 : 3);
  const seen = new Set<string>();
  const found: { shape: ChordShape; score: number; low: number }[] = [];
  const maxBase = Math.min(MAX_FRET - 3, 14);

  for (let base = 1; base <= maxBase; base++) {
    // Choices per string: not played, open, or a chord tone within frets base..base+3.
    const options = tuning.map((open) => {
      const o = [-1];
      if (tones.has(pc(open + capo))) o.push(0);
      for (let f = base; f <= base + 3; f++) if (tones.has(pc(open + capo + f))) o.push(f);
      return o;
    });
    const frets = new Array<number>(n).fill(-1);
    const visit = (s: number) => {
      if (s === n) {
        consider([...frets]);
        return;
      }
      for (const f of options[s]) {
        frets[s] = f;
        visit(s + 1);
      }
    };
    visit(0);
  }

  function consider(frets: number[]) {
    const played = frets.map((f, i) => (f >= 0 ? i : -1)).filter((i) => i >= 0);
    if (played.length < minStrings) return;
    // Strings left out only at the top or bottom: no muted string in the middle.
    if (played[played.length - 1] - played[0] + 1 !== played.length) return;
    const pitches = played.map((s) => tuning[s] + capo + frets[s]);
    const lowest = played[played.length - 1];
    if (pc(tuning[lowest] + capo + frets[lowest]) !== bassPc) return;
    const present = new Set(pitches.map(pc));
    if (!required.every((p) => present.has(p))) return;
    if (chord.bass !== undefined && !present.has(chord.root)) return;
    const fretted = played.filter((s) => frets[s] > 0).map((s) => frets[s]);
    const min = fretted.length ? Math.min(...fretted) : 0;
    const max = fretted.length ? Math.max(...fretted) : 0;
    if (max - min > 3) return;
    // Fingers: one barre on the lowest fret when it covers several strings without opens between.
    const atMin = played.filter((s) => frets[s] === min);
    let fingers = fretted.length;
    if (min > 0 && atMin.length > 1) {
      const span = played.filter((s) => s >= atMin[0] && s <= atMin[atMin.length - 1]);
      if (span.every((s) => frets[s] >= min)) fingers = fretted.length - atMin.length + 1;
    }
    if (fingers > 4) return;
    const key = frets.join(',');
    if (seen.has(key)) return;
    seen.add(key);
    const opens = played.filter((s) => frets[s] === 0).length;
    // Open strings help in first position and are awkward high up the neck.
    const openCost = max <= 4 ? -0.3 : 0.9;
    const score = min * 0.8 + (n - played.length) * 1.2 + fingers * 0.6 + (max - min) * 0.4 + opens * openCost - present.size * 0.2;
    found.push({ shape: withFirstFret(frets), score, low: min });
  }

  found.sort((a, b) => a.score - b.score);
  // Variety: at most three shapes per position.
  const perPosition = new Map<number, number>();
  const out: ChordShape[] = [];
  for (const f of found) {
    const k = Math.floor(f.low / 3);
    const c = perPosition.get(k) ?? 0;
    if (c >= 3) continue;
    perPosition.set(k, c + 1);
    out.push(f.shape);
    if (out.length >= limit) break;
  }
  return out;
}

/** "x02210": a shape as text, lowest string first (as chord charts write it). */
export function shapeText(shape: ChordShape): string {
  const low = [...shape.frets].reverse();
  const wide = low.some((f) => f > 9);
  return low.map((f) => (f < 0 ? 'x' : String(f))).join(wide ? '-' : '');
}
