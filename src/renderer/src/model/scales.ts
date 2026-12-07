/** Scales for the fretboard overlay and the scale finder. */

export interface Scale {
  id: string;
  name: string;
  /** Semitones above the root. */
  intervals: number[];
}

export const SCALES: Scale[] = [
  { id: 'major', name: 'Major (Ionian)', intervals: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'minor', name: 'Natural minor (Aeolian)', intervals: [0, 2, 3, 5, 7, 8, 10] },
  { id: 'minorPenta', name: 'Minor pentatonic', intervals: [0, 3, 5, 7, 10] },
  { id: 'majorPenta', name: 'Major pentatonic', intervals: [0, 2, 4, 7, 9] },
  { id: 'blues', name: 'Blues', intervals: [0, 3, 5, 6, 7, 10] },
  { id: 'majorBlues', name: 'Major blues', intervals: [0, 2, 3, 4, 7, 9] },
  { id: 'harmonicMinor', name: 'Harmonic minor', intervals: [0, 2, 3, 5, 7, 8, 11] },
  { id: 'melodicMinor', name: 'Melodic minor', intervals: [0, 2, 3, 5, 7, 9, 11] },
  { id: 'dorian', name: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10] },
  { id: 'phrygian', name: 'Phrygian', intervals: [0, 1, 3, 5, 7, 8, 10] },
  { id: 'lydian', name: 'Lydian', intervals: [0, 2, 4, 6, 7, 9, 11] },
  { id: 'mixolydian', name: 'Mixolydian', intervals: [0, 2, 4, 5, 7, 9, 10] },
  { id: 'locrian', name: 'Locrian', intervals: [0, 1, 3, 5, 6, 8, 10] },
  { id: 'phrygianDominant', name: 'Phrygian dominant', intervals: [0, 1, 4, 5, 7, 8, 10] },
  { id: 'wholeTone', name: 'Whole tone', intervals: [0, 2, 4, 6, 8, 10] },
  { id: 'diminished', name: 'Diminished (half-whole)', intervals: [0, 1, 3, 4, 6, 7, 9, 10] },
];

export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** A scale chosen for the fretboard overlay. */
export interface ScaleChoice {
  root: number;
  scale: string;
}

export const scaleById = (id: string) => SCALES.find((s) => s.id === id);

/** Pitch classes of a scale, root first. */
export function scaleNotes(c: ScaleChoice): number[] {
  return (scaleById(c.scale)?.intervals ?? []).map((i) => (c.root + i) % 12);
}

export function scaleLabel(c: ScaleChoice): string {
  return `${NOTE_NAMES[c.root]} ${scaleById(c.scale)?.name ?? ''}`.trim();
}

/** The scale degree of a pitch (0 = root), or -1 when it is not in the scale. */
export function scaleDegree(c: ScaleChoice, pitch: number): number {
  const iv = (((pitch - c.root) % 12) + 12) % 12;
  return scaleById(c.scale)?.intervals.indexOf(iv) ?? -1;
}

/**
 * Scales that hold all of these pitches (MIDI or pitch classes), best fits first: fewest notes
 * the music does not use, then the root among the notes (and most often the first or lowest).
 * `tonic` is a pitch class that should rank first as the root, e.g. the first or last note.
 */
export function findScales(pitches: number[], tonic?: number, limit = 12): (ScaleChoice & { extra: number })[] {
  const used = new Set(pitches.map((p) => ((p % 12) + 12) % 12));
  if (!used.size) return [];
  const out: (ScaleChoice & { extra: number; score: number })[] = [];
  for (let root = 0; root < 12; root++) {
    for (const s of SCALES) {
      const notes = new Set(s.intervals.map((i) => (root + i) % 12));
      if (![...used].every((p) => notes.has(p))) continue;
      const extra = notes.size - used.size;
      // Common scales first among equal fits.
      const common = SCALES.indexOf(s) < 4 ? 0 : SCALES.indexOf(s) < 8 ? 0.3 : 0.6;
      const score = extra * 2 + (used.has(root) ? 0 : 3) + (tonic !== undefined && root === ((tonic % 12) + 12) % 12 ? -1.5 : 0) + common;
      out.push({ root, scale: s.id, extra, score });
    }
  }
  return out
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map(({ root, scale, extra }) => ({ root, scale, extra }));
}
