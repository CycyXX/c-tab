import { barTicks } from './durations';
import type { Beat, BendPoint, Dynamic, LeftFinger, Rasgueado, RightFinger, Song, Track } from './types';

/**
 * Expression marks of B9: whammy bar presets, hairpins (crescendo / decrescendo), tempo ramps,
 * rasgueado and fingering. Plain functions, used by the conversion for playback and by the UI.
 */

// ------------------------------------------------------------------ whammy bar

export const WHAMMY_PRESETS: { id: string; name: string; points: (v: number) => BendPoint[] }[] = [
  { id: 'dive', name: 'Dive', points: (v) => [{ offset: 0, value: 0 }, { offset: 30, value: -v }, { offset: 60, value: -v }] },
  { id: 'dip', name: 'Dip', points: (v) => [{ offset: 0, value: 0 }, { offset: 30, value: -v }, { offset: 60, value: 0 }] },
  { id: 'predive', name: 'Pre-dive', points: (v) => [{ offset: 0, value: -v }, { offset: 60, value: -v }] },
  { id: 'prediveRelease', name: 'Pre-dive & release', points: (v) => [{ offset: 0, value: -v }, { offset: 60, value: 0 }] },
  { id: 'pullUp', name: 'Pull up', points: (v) => [{ offset: 0, value: 0 }, { offset: 30, value: v }, { offset: 60, value: v }] },
  { id: 'pullUpRelease', name: 'Pull up & release', points: (v) => [{ offset: 0, value: 0 }, { offset: 30, value: v }, { offset: 60, value: 0 }] },
];

/** Depths in quarter tones. */
export const WHAMMY_AMOUNTS = [
  { v: 1, name: '¼ tone' },
  { v: 2, name: '½ step' },
  { v: 4, name: '1 step' },
  { v: 6, name: '1½ steps' },
  { v: 8, name: '2 steps' },
  { v: 12, name: '3 steps' },
  { v: 24, name: 'Octave' },
];

/** Whammy values the synthesizer can play: 8 steps down (an octave and more) to 4 steps up. */
export const WHAMMY_RANGE: [number, number] = [-32, 16];

/** The preset a whammy's points were made from, and its depth (null for a hand-made curve). */
export function whammyPreset(points: BendPoint[]): { id: string; amount: number } | null {
  const amount = Math.max(...points.map((p) => Math.abs(p.value)));
  for (const p of WHAMMY_PRESETS) {
    const want = p.points(amount);
    if (want.length === points.length && want.every((q, i) => q.offset === points[i].offset && q.value === points[i].value)) return { id: p.id, amount };
  }
  return null;
}

// ------------------------------------------------------------------ hairpins

export const DYNAMIC_ORDER: Dynamic[] = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'];
/** Beats play forte unless marked otherwise. */
const DEFAULT_LEVEL = 5;

/**
 * Playback loudness (index into DYNAMIC_ORDER) of the beats under and after hairpins, per voice.
 * A hairpin runs over consecutive beats with the same `hairpin`; it moves from the dynamics in
 * effect towards the marking right after it, or two steps when there is none (or it points the
 * other way). After a hairpin without a marking the new level holds until the next marking.
 * Beats not in the map play at their marked dynamics.
 */
export function hairpinLevels(track: Pick<Track, 'bars'>): Map<Beat, number> {
  const out = new Map<Beat, number>();
  const voices = Math.max(...track.bars.map((b) => b.voices.length), 1);
  for (let v = 0; v < voices; v++) {
    const beats = track.bars.flatMap((b) => b.voices[v]?.beats ?? []);
    let level = DEFAULT_LEVEL;
    /** Level reached by a hairpin with no marking after it. */
    let carried: number | null = null;
    let i = 0;
    while (i < beats.length) {
      const b = beats[i];
      if (b.dynamics) {
        level = DYNAMIC_ORDER.indexOf(b.dynamics);
        carried = null;
      }
      if (!b.hairpin) {
        if (carried !== null) out.set(b, carried);
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < beats.length && beats[j + 1].hairpin === b.hairpin && !beats[j + 1].dynamics) j++;
      const start: number = carried ?? level;
      const dir = b.hairpin === 'cresc' ? 1 : -1;
      const next = beats[j + 1]?.dynamics;
      let target: number = start + 2 * dir;
      if (next && (DYNAMIC_ORDER.indexOf(next) - start) * dir > 0) target = DYNAMIC_ORDER.indexOf(next);
      target = Math.max(0, Math.min(DYNAMIC_ORDER.length - 1, target));
      const n = j - i + 1;
      for (let k = 0; k < n; k++) out.set(beats[i + k], Math.round(start + ((target - start) * k) / n));
      level = target;
      carried = next ? null : target;
      i = j + 1;
    }
  }
  return out;
}

// ------------------------------------------------------------------ tempo ramps

export interface RampPoint {
  /** Position in the bar, 0..1. */
  ratio: number;
  bpm: number;
}

/** The tempo of bar `i` if it sets one (bar 1 always does). */
const barTempo = (song: Pick<Song, 'masterBars' | 'tempo'>, i: number) => (i === 0 ? (song.masterBars[0]?.tempo ?? song.tempo) : song.masterBars[i]?.tempo);

/**
 * The tempo ramps of a song: for each ramp's first bar, its direction, and for each bar of the
 * ramp the in-between tempos (every eighth note) that make the change gradual. The first bar's
 * own tempo is not among them; the target bar sets its tempo as usual.
 */
export function tempoRamps(song: Pick<Song, 'masterBars' | 'tempo'>, stepTicks = 480) {
  const starts = new Map<number, 'accel' | 'rit'>();
  const steps = new Map<number, RampPoint[]>();
  song.masterBars.forEach((mb, i) => {
    const from = barTempo(song, i);
    if (!mb.tempoRamp || !from) return;
    let j = i + 1;
    while (j < song.masterBars.length && !song.masterBars[j].tempo) j++;
    const to = song.masterBars[j]?.tempo;
    if (!to || to === from) return;
    starts.set(i, to > from ? 'accel' : 'rit');
    let total = 0;
    for (let k = i; k < j; k++) total += barTicks(song.masterBars[k]);
    let at = 0;
    for (let k = i; k < j; k++) {
      const len = barTicks(song.masterBars[k]);
      const points: RampPoint[] = [];
      for (let t = k === i ? stepTicks : 0; t < len; t += stepTicks) {
        points.push({ ratio: t / len, bpm: Math.round((from + ((to - from) * (at + t)) / total) * 100) / 100 });
      }
      if (points.length) steps.set(k, points);
      at += len;
    }
  });
  return { starts, steps };
}

// ------------------------------------------------------------------ rasgueado

export const RASGUEADOS: { id: Rasgueado; name: string }[] = [
  { id: 'ii', name: 'i i' },
  { id: 'mi', name: 'm i' },
  { id: 'miiTriplet', name: 'm i i (triplet)' },
  { id: 'miiAnapaest', name: 'm i i (anapaest)' },
  { id: 'pmpTriplet', name: 'p m p (triplet)' },
  { id: 'pmpAnapaest', name: 'p m p (anapaest)' },
  { id: 'peiTriplet', name: 'p e i (triplet)' },
  { id: 'peiAnapaest', name: 'p e i (anapaest)' },
  { id: 'paiTriplet', name: 'p a i (triplet)' },
  { id: 'paiAnapaest', name: 'p a i (anapaest)' },
  { id: 'amiTriplet', name: 'a m i (triplet)' },
  { id: 'amiAnapaest', name: 'a m i (anapaest)' },
  { id: 'ppp', name: 'p p p' },
  { id: 'amii', name: 'a m i i' },
  { id: 'amip', name: 'a m i p' },
  { id: 'eami', name: 'e a m i' },
  { id: 'eamii', name: 'e a m i i' },
  { id: 'peami', name: 'p e a m i' },
];
export const RASGUEADO_IDS = RASGUEADOS.map((r) => r.id);

// ------------------------------------------------------------------ fingering

export const LEFT_FINGERS: { id: LeftFinger; name: string; label: string }[] = [
  { id: 0, name: 'Thumb', label: 'T' },
  { id: 1, name: 'Index', label: '1' },
  { id: 2, name: 'Middle', label: '2' },
  { id: 3, name: 'Ring', label: '3' },
  { id: 4, name: 'Little', label: '4' },
];
export const RIGHT_FINGERS: { id: RightFinger; name: string }[] = [
  { id: 'p', name: 'Thumb (p)' },
  { id: 'i', name: 'Index (i)' },
  { id: 'm', name: 'Middle (m)' },
  { id: 'a', name: 'Ring (a)' },
  { id: 'c', name: 'Little (c)' },
];
