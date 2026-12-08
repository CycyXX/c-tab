import type { Beat, DurationValue, MasterBar, Voice } from './types';

/** Ticks per quarter note, same resolution alphaTab uses for MIDI. */
export const QUARTER_TICKS = 960;
const WHOLE_TICKS = QUARTER_TICKS * 4;

export const DURATIONS: DurationValue[] = [1, 2, 4, 8, 16, 32, 64];

export const DURATION_NAMES: Record<DurationValue, string> = {
  1: 'Whole',
  2: 'Half',
  4: 'Quarter',
  8: 'Eighth',
  16: '16th',
  32: '32nd',
  64: '64th',
};

/**
 * Two tick counts closer than this are the same length. Tuplet lengths are fractions (a 16th
 * septuplet is 137.14 ticks), so sums of beats are compared with this tolerance.
 */
export const TICK_EPS = 0.5;

/** A beat's length in ticks; exact, so fractional for tuplets such as 5:4 or 7:4. Grace notes take none. */
export function beatTicks(beat: Pick<Beat, 'duration' | 'dots' | 'tuplet' | 'grace'>): number {
  if (beat.grace) return 0;
  let t = WHOLE_TICKS / beat.duration;
  if (beat.dots === 1) t *= 1.5;
  else if (beat.dots === 2) t *= 1.75;
  if (beat.tuplet && beat.tuplet[0] > 0 && beat.tuplet[1] > 0) t = (t * beat.tuplet[1]) / beat.tuplet[0];
  return t;
}

export function barTicks(mb: Pick<MasterBar, 'num' | 'den'>): number {
  return Math.round((WHOLE_TICKS * mb.num) / mb.den);
}

export function voiceTicks(voice: Voice): number {
  let t = 0;
  for (const b of voice.beats) t += beatTicks(b);
  return t;
}

export type BarFill = 'empty' | 'under' | 'full' | 'over';

export function voiceFill(voice: Voice, mb: MasterBar): BarFill {
  if (voice.beats.length === 0) return 'empty';
  const have = voiceTicks(voice);
  const want = barTicks(mb);
  // A pickup bar is as long as its notes.
  if (Math.abs(have - want) < TICK_EPS || (mb.pickup && have < want)) return 'full';
  return have < want ? 'under' : 'over';
}

/** Longer duration value (smaller number), clamped. */
export function longer(d: DurationValue): DurationValue {
  const i = DURATIONS.indexOf(d);
  return DURATIONS[Math.max(0, i - 1)];
}

/**
 * A longer value for a beat that must stay within `room` ticks (the bar's length less the
 * other beats): one step longer if that fits, otherwise the longest plain or dotted value that
 * still does. Null when nothing longer fits. A tuplet stays a tuplet.
 */
export function longerWithin(
  beat: Pick<Beat, 'duration' | 'dots' | 'tuplet'>,
  room: number,
): { duration: DurationValue; dots: Beat['dots'] } | null {
  const now = beatTicks(beat);
  const step = longer(beat.duration);
  if (step !== beat.duration && beatTicks({ ...beat, duration: step }) <= room + TICK_EPS) return { duration: step, dots: beat.dots };
  let best: { duration: DurationValue; dots: Beat['dots']; ticks: number } | null = null;
  for (const duration of DURATIONS)
    for (const dots of [0, 1] as const) {
      const ticks = beatTicks({ duration, dots, tuplet: beat.tuplet });
      if (ticks > now + TICK_EPS && ticks <= room + TICK_EPS && (!best || ticks > best.ticks)) best = { duration, dots: dots || undefined, ticks };
    }
  return best && { duration: best.duration, dots: best.dots };
}

export function shorter(d: DurationValue): DurationValue {
  const i = DURATIONS.indexOf(d);
  return DURATIONS[Math.min(DURATIONS.length - 1, i + 1)];
}

/**
 * The rhythm of a beat added at the end of a voice: the chosen one, or, when that would run
 * past the end of the bar, the longest plain or dotted value that fills the space left (no
 * note is split across the barline). A full bar, or less than a 64th left, keeps the chosen one.
 */
export function fitToBar<R extends Pick<Beat, 'duration' | 'dots' | 'tuplet'>>(want: R, voice: Voice, mb: Pick<MasterBar, 'num' | 'den'>): R | Pick<Beat, 'duration' | 'dots'> {
  const room = barTicks(mb) - voiceTicks(voice);
  if (room < TICK_EPS || beatTicks(want) <= room + TICK_EPS) return want;
  const fit = ticksToDurations(room)[0];
  return fit ? { duration: fit.duration, dots: fit.dots || undefined } : want;
}

/**
 * Splits a tick span into the fewest plain (possibly dotted) durations, longest first.
 * Used to fill the rest of a bar with rests.
 */
export function ticksToDurations(ticks: number): { duration: DurationValue; dots: 0 | 1 }[] {
  const out: { duration: DurationValue; dots: 0 | 1 }[] = [];
  let left = ticks;
  for (const d of DURATIONS) {
    const plain = WHOLE_TICKS / d;
    const dotted = plain * 1.5;
    while (left >= dotted && d !== 64) {
      out.push({ duration: d, dots: 1 });
      left -= dotted;
    }
    while (left >= plain) {
      out.push({ duration: d, dots: 0 });
      left -= plain;
    }
  }
  return out;
}
