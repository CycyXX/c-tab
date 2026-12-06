/**
 * Allowed ranges for values typed into dialogs or read from files. The commands apply them, so
 * a cleared field (0), a typo (100000) or a hand-edited file can't break playback or layout.
 */

export const TEMPO_RANGE = [10, 500] as const;
export const TIME_NUM_RANGE = [1, 32] as const;
export const TIME_DENS = [1, 2, 4, 8, 16, 32] as const;
export const CAPO_RANGE = [0, 24] as const;
export const PITCH_RANGE = [0, 127] as const;

/** Rounds and clamps `v` to lo..hi; anything that is not a finite number gives `fallback`. */
export function clampInt(v: unknown, [lo, hi]: readonly [number, number], fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback;
}

/** A tempo of 0 or less is a missing value (a cleared field), not a very slow song. */
export const clampTempo = (v: unknown, fallback = 120) => (typeof v === 'number' && v > 0 ? clampInt(v, TEMPO_RANGE, fallback) : fallback);
/** Likewise 0 beats in a bar is a missing value. */
export const clampTimeNum = (v: unknown, fallback = 4) => (typeof v === 'number' && v >= 1 ? clampInt(v, TIME_NUM_RANGE, fallback) : fallback);
export const clampCapo = (v: unknown, fallback = 0) => clampInt(v, CAPO_RANGE, fallback);
export const clampPitch = (v: unknown, fallback = 40) => clampInt(v, PITCH_RANGE, fallback);

export function clampTimeDen(v: unknown, fallback = 4): number {
  return (TIME_DENS as readonly unknown[]).includes(v) ? (v as number) : fallback;
}
