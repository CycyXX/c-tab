import type { TrackKind } from './types';

export interface TuningPreset {
  name: string;
  /** MIDI pitches, highest string first. */
  pitches: number[];
}

const g6: TuningPreset[] = [
  { name: 'Standard (E)', pitches: [64, 59, 55, 50, 45, 40] },
  { name: 'Eb Standard', pitches: [63, 58, 54, 49, 44, 39] },
  { name: 'D Standard', pitches: [62, 57, 53, 48, 43, 38] },
  { name: 'C# Standard', pitches: [61, 56, 52, 47, 42, 37] },
  { name: 'C Standard', pitches: [60, 55, 51, 46, 41, 36] },
  { name: 'B Standard', pitches: [59, 54, 50, 45, 40, 35] },
  { name: 'Drop D', pitches: [64, 59, 55, 50, 45, 38] },
  { name: 'Drop C#', pitches: [63, 58, 54, 49, 44, 37] },
  { name: 'Drop C', pitches: [62, 57, 53, 48, 43, 36] },
  { name: 'Drop B', pitches: [61, 56, 52, 47, 42, 35] },
  { name: 'Drop A', pitches: [59, 54, 50, 45, 40, 33] },
  { name: 'Open G', pitches: [62, 59, 55, 50, 43, 38] },
  { name: 'Open D', pitches: [62, 57, 54, 50, 45, 38] },
  { name: 'Open E', pitches: [64, 59, 56, 52, 47, 40] },
  { name: 'Open C', pitches: [64, 60, 55, 48, 43, 36] },
  { name: 'DADGAD', pitches: [62, 57, 55, 50, 45, 38] },
];

const g7: TuningPreset[] = [
  { name: 'B Standard (7)', pitches: [64, 59, 55, 50, 45, 40, 35] },
  { name: 'Bb Standard (7)', pitches: [63, 58, 54, 49, 44, 39, 34] },
  { name: 'A Standard (7)', pitches: [62, 57, 53, 48, 43, 38, 33] },
  { name: 'Drop A (7)', pitches: [64, 59, 55, 50, 45, 40, 33] },
  { name: 'Drop Ab (7)', pitches: [63, 58, 54, 49, 44, 39, 32] },
  { name: 'Drop G (7)', pitches: [62, 57, 53, 48, 43, 38, 31] },
];

const g8: TuningPreset[] = [
  { name: 'F# Standard (8)', pitches: [64, 59, 55, 50, 45, 40, 35, 30] },
  { name: 'Drop E (8)', pitches: [64, 59, 55, 50, 45, 40, 35, 28] },
  { name: 'E Standard (8)', pitches: [62, 57, 53, 48, 43, 38, 33, 28] },
];

const b4: TuningPreset[] = [
  { name: 'Standard (EADG)', pitches: [43, 38, 33, 28] },
  { name: 'Eb Standard', pitches: [42, 37, 32, 27] },
  { name: 'D Standard', pitches: [41, 36, 31, 26] },
  { name: 'Drop D', pitches: [43, 38, 33, 26] },
  { name: 'Drop C', pitches: [41, 36, 31, 24] },
  { name: 'BEAD', pitches: [38, 33, 28, 23] },
];

const b5: TuningPreset[] = [
  { name: 'Standard (BEADG)', pitches: [43, 38, 33, 28, 23] },
  { name: 'Drop A (5)', pitches: [43, 38, 33, 28, 21] },
  { name: 'A Standard (5)', pitches: [41, 36, 31, 26, 21] },
  { name: 'High C (EADGC)', pitches: [48, 43, 38, 33, 28] },
];

const b6: TuningPreset[] = [{ name: 'Standard (BEADGC)', pitches: [48, 43, 38, 33, 28, 23] }];

export function tuningPresets(kind: TrackKind, strings: number): TuningPreset[] {
  if (kind === 'guitar') return strings === 7 ? g7 : strings === 8 ? g8 : strings === 6 ? g6 : [];
  if (kind === 'bass') return strings === 5 ? b5 : strings === 6 ? b6 : strings === 4 ? b4 : [];
  return [];
}

export function defaultTuning(kind: TrackKind, strings: number): TuningPreset {
  const p = tuningPresets(kind, strings)[0];
  if (p) return p;
  // Fallback: stack fourths below E4 / G2.
  const top = kind === 'bass' ? 43 : 64;
  return { name: 'Custom', pitches: Array.from({ length: strings }, (_, i) => top - 5 * i) };
}

export function findPresetName(kind: TrackKind, pitches: number[]): string | undefined {
  return tuningPresets(kind, pitches.length).find((p) => p.pitches.join() === pitches.join())?.name;
}

export const STRING_COUNTS: Record<Exclude<TrackKind, 'drums'>, number[]> = {
  guitar: [6, 7, 8],
  bass: [4, 5, 6],
};
