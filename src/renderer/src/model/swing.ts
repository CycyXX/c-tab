import type { MasterBar } from './types';

export type Swing = NonNullable<MasterBar['tripletFeel']>;

interface SwingInfo {
  id: Swing;
  label: string;
  /** Length of the note that gets swung (the first of a pair), in MIDI ticks (960 per quarter). */
  unit: number;
  /** Share of the pair the first note takes: 2/3 is the triplet shuffle (2:1), 3/4 is hard (3:1). */
  ratio: number;
}

export const SWINGS: SwingInfo[] = [
  { id: '8th', label: 'Swing 8ths (triplet)', unit: 480, ratio: 2 / 3 },
  { id: 'dotted8th', label: 'Hard swing 8ths (dotted)', unit: 480, ratio: 3 / 4 },
  { id: '16th', label: 'Swing 16ths (triplet)', unit: 240, ratio: 2 / 3 },
  { id: 'dotted16th', label: 'Hard swing 16ths (dotted)', unit: 240, ratio: 3 / 4 },
];

export const swingInfo = (id: Swing | undefined) => SWINGS.find((s) => s.id === id);
export const SWING_IDS: ReadonlySet<string> = new Set(SWINGS.map((s) => s.id));
export const swingLabel = (id: Swing | undefined) => swingInfo(id)?.label ?? 'Straight';

/** Where a point `q` ticks into a pair of notes ends up. `slot` is the pair's length (shorter at the end of an odd bar). */
export function swingWarp(q: number, slot: number, info: Pick<SwingInfo, 'unit' | 'ratio'>): number {
  const { unit, ratio } = info;
  if (slot <= unit) return q;
  const mid = Math.min(unit * 2 * ratio, slot);
  return q <= unit ? (q * mid) / unit : mid + ((q - unit) * (slot - mid)) / (slot - unit);
}
