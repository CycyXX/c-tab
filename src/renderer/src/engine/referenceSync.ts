import type { ReferenceAudio, SyncPoint } from '../model/types';

/**
 * Lining up a recording with the tab. The tab's time axis is seconds at 100 % speed; sync
 * points say where bars start in the recording, and between them the recording is stretched
 * evenly (its playback rate follows the slope).
 */

/** One bar as it is played (repeats appear again), with its start in tab seconds. */
export interface TimelineBar {
  bar: number;
  start: number;
}

/** A tab time and the recording time that belongs to it, both in seconds. */
export interface SyncAnchor {
  t: number;
  r: number;
}

/** The slowest and fastest the recording is stretched between two sync points. */
const MIN_SLOPE = 0.5;
const MAX_SLOPE = 2;

/**
 * The play order of bars from alphaTab's tick lookup (start/end in ticks, tempo in BPM). Tempo
 * changes inside a bar (tempo ramps: absolute ticks) are followed when given.
 */
export function barTimeline(
  lookups: { bar: number; startTick: number; endTick: number; tempo: number; tempoChanges?: { tick: number; tempo: number }[] }[],
): TimelineBar[] {
  const out: TimelineBar[] = [];
  const secs = (ticks: number, bpm: number) => (ticks / 960) * (60 / (bpm > 0 ? bpm : 120));
  let t = 0;
  for (const m of lookups) {
    out.push({ bar: m.bar, start: t });
    const changes = (m.tempoChanges ?? []).filter((c) => c.tick > m.startTick && c.tick < m.endTick);
    let tick = m.startTick;
    let bpm = m.tempoChanges?.find((c) => c.tick <= m.startTick)?.tempo ?? m.tempo;
    for (const c of changes) {
      t += secs(c.tick - tick, bpm);
      tick = c.tick;
      bpm = c.tempo;
    }
    t += secs(m.endTick - tick, bpm);
  }
  return out;
}

/** Anchors in tab-time order: bar 1 at the offset, then each sync point at its bar's first play. */
export function syncAnchors(timeline: TimelineBar[], ref: Pick<ReferenceAudio, 'offsetMs' | 'syncPoints'>): SyncAnchor[] {
  const first = new Map<number, number>();
  for (const b of timeline) if (!first.has(b.bar)) first.set(b.bar, b.start);
  const anchors: SyncAnchor[] = [{ t: 0, r: ref.offsetMs / 1000 }];
  for (const p of ref.syncPoints ?? []) {
    const t = first.get(p.bar);
    if (t === undefined || t <= 0) continue;
    anchors.push({ t, r: p.ms / 1000 });
  }
  anchors.sort((a, b) => a.t - b.t);
  // Keep the recording moving forward: drop points that would make it go back.
  return anchors.filter((a, i) => i === 0 || a.r > anchors[i - 1].r);
}

/** Where the recording should be at tab time `s`, and how fast it should run there (1 = as recorded). */
export function recordingAt(anchors: SyncAnchor[], s: number): { time: number; slope: number } {
  if (anchors.length < 2) return { time: s + (anchors[0]?.r ?? 0) - (anchors[0]?.t ?? 0), slope: 1 };
  let i = 0;
  while (i < anchors.length - 2 && anchors[i + 1].t <= s) i++;
  const a = anchors[i];
  const b = anchors[i + 1];
  const slope = Math.max(MIN_SLOPE, Math.min(MAX_SLOPE, (b.r - a.r) / (b.t - a.t)));
  // Past the last point the recording keeps the last section's speed.
  return { time: a.r + (s - a.t) * slope, slope };
}

/** A tap: this bar of the play order starts at `r` seconds in the recording. */
export interface Tap {
  index: number;
  r: number;
}

/**
 * Turns taps into the reference's new offset and sync points. Tapped bars replace the old
 * points between the first and last tapped bar; a bar heard again in a repeat keeps its first tap.
 */
export function applyTaps(
  timeline: TimelineBar[],
  ref: Pick<ReferenceAudio, 'offsetMs' | 'syncPoints'>,
  taps: Tap[],
): { offsetMs: number; syncPoints: SyncPoint[] } {
  const tapped = new Map<number, number>();
  for (const tap of taps) {
    const bar = timeline[tap.index]?.bar;
    if (bar === undefined || tapped.has(bar)) continue;
    tapped.set(bar, Math.round(tap.r * 1000));
  }
  let offsetMs = ref.offsetMs;
  if (!tapped.size) return { offsetMs, syncPoints: [...(ref.syncPoints ?? [])] };
  const bars = [...tapped.keys()];
  const lo = Math.min(...bars);
  const hi = Math.max(...bars);
  const points = (ref.syncPoints ?? []).filter((p) => p.bar < lo || p.bar > hi);
  for (const [bar, ms] of tapped) {
    if (bar === 0) offsetMs = ms;
    else points.push({ bar, ms });
  }
  points.sort((a, b) => a.bar - b.bar);
  // Points out of order (a mistimed tap) would run the recording backwards: drop them.
  const clean: SyncPoint[] = [];
  let last = offsetMs;
  for (const p of points) {
    if (p.ms > last) {
      clean.push(p);
      last = p.ms;
    }
  }
  return { offsetMs, syncPoints: clean };
}
