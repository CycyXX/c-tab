import { midi, model } from '@coderline/alphatab';
import { playedSpan } from './swing';

/**
 * Makes the generated playback sound less mechanical, the way a player would:
 * small variations in loudness and timing, stronger notes on the beat, softer upstrokes and
 * palm mutes, and chords strummed across the strings instead of hit all at once.
 *
 * It edits the MIDI that alphaTab generates (the `midiLoad` event) before the synthesizer gets it.
 * The randomness is seeded by position, so the same song always plays the same way.
 * Note starts are only ever moved later, by at most half the note's length, so a note never
 * overlaps its own end or the previous note on the same key.
 */

let enabled = true;
export function setHumanize(on: boolean) {
  enabled = on;
}
export function isHumanizeEnabled() {
  return enabled;
}

/** One played occurrence of a master bar in MIDI ticks (repeats appear several times). */
export interface BarSpan {
  start: number;
  end: number;
  index: number;
}

export const HUMANIZE = {
  /** Random loudness variation, ± dB. */
  velocityJitterDb: 1.2,
  downbeatDb: 1.5,
  beatDb: 0.7,
  /** Notes off the 8th-note grid (16ths and so on). */
  weakDb: -0.8,
  upstrokeDb: -1.0,
  palmMuteDb: -2.5,
  /** Largest delay of a beat, ms. */
  timingMs: 7,
  drumTimingMs: 4,
  /** Delay between neighbouring strings in a strummed chord, ms. */
  strumMsPerString: 2.5,
};

const QUARTER = 960;
// alphaTab's own values (its NoteOn is 0x80 and NoteOff 0x90, the reverse of the MIDI status bytes).
const NOTE_ON: number = midi.MidiEventType.NoteOn;
const NOTE_OFF: number = midi.MidiEventType.NoteOff;
const TEMPO: number = midi.MidiEventType.TempoChange;

/** Deterministic hash of a few integers to [0, 1). */
function rand(a: number, b: number, c: number, salt: number): number {
  let h = Math.imul(a + 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (b + 0x632be5ab), 0xc2b2ae35);
  h = Math.imul(h ^ (c + 0x27d4eb2f), 0x165667b1);
  h = Math.imul(h ^ (salt + 0x1b873593), 0x2c1b3c6d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export function barSpans(lookup: midi.MidiTickLookup): BarSpan[] {
  return lookup.masterBars.map((m) => ({ start: m.start, end: m.end, index: m.masterBar.index }));
}

export function findSpan(spans: BarSpan[], tick: number): BarSpan | null {
  let lo = 0;
  let hi = spans.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (spans[mid].start <= tick) lo = mid + 1;
    else hi = mid - 1;
  }
  const s = spans[hi];
  return s && tick < s.end ? s : null;
}

/** The beat sounding at `offset` ticks into the bar, preferring one that contains `key`. */
export function findBeat(bars: model.Bar[], offset: number, key: number): { beat: model.Beat; note: model.Note | null } | null {
  let fallback: model.Beat | null = null;
  for (const bar of bars) {
    for (const voice of bar.voices) {
      for (const beat of voice.beats) {
        if (beat.isRest || beat.isEmpty) continue;
        const at = playedSpan(beat);
        if (offset < at.start || offset >= at.start + Math.max(1, at.duration)) continue;
        const note = beat.notes.find((n) => n.calculateRealValue(false, true) === key) ?? null;
        if (note) return { beat, note };
        fallback ??= beat;
      }
    }
  }
  return fallback ? { beat: fallback, note: null } : null;
}

const dbToFactor = (db: number) => Math.pow(10, db / 20);

export function humanizeMidi(file: midi.MidiFile, score: model.Score, spans: BarSpan[], opts = HUMANIZE) {
  // Tempo map, for converting milliseconds to ticks.
  const tempos: { tick: number; bpm: number }[] = [];
  for (const track of file.tracks)
    for (const e of track.events) if (e.type === TEMPO) tempos.push({ tick: e.tick, bpm: (e as midi.TempoChangeEvent).beatsPerMinute });
  tempos.sort((a, b) => a.tick - b.tick);
  const bpmAt = (tick: number) => {
    let bpm = tempos[0]?.bpm || 120;
    for (const t of tempos) {
      if (t.tick > tick) break;
      bpm = t.bpm || bpm;
    }
    return bpm;
  };

  for (const track of file.tracks) {
    // Pair note-ons with their note-offs to know each note's length.
    const open = new Map<number, midi.NoteOnEvent[]>();
    const length = new Map<midi.NoteOnEvent, number>();
    const groups = new Map<string, midi.NoteOnEvent[]>();
    for (const e of track.events) {
      if (e.type === NOTE_ON) {
        const on = e as midi.NoteOnEvent;
        const k = on.channel * 128 + on.noteKey;
        let q = open.get(k);
        if (!q) open.set(k, (q = []));
        q.push(on);
        const g = `${on.track}:${on.tick}`;
        let list = groups.get(g);
        if (!list) groups.set(g, (list = []));
        list.push(on);
      } else if (e.type === NOTE_OFF) {
        const off = e as midi.NoteOffEvent;
        const on = open.get(off.channel * 128 + off.noteKey)?.shift();
        if (on) length.set(on, off.tick - on.tick);
      }
    }
    if (groups.size === 0) continue;

    for (const group of groups.values()) humanizeGroup(group, length, file.tickShift, score, spans, bpmAt, opts);
    track.events.sort((a, b) => a.tick - b.tick);
  }
}

function humanizeGroup(
  group: midi.NoteOnEvent[],
  length: Map<midi.NoteOnEvent, number>,
  tickShift: number,
  score: model.Score,
  spans: BarSpan[],
  bpmAt: (tick: number) => number,
  opts: typeof HUMANIZE,
) {
  const first = group[0];
  const tick = first.tick;
  const scoreTick = tick - tickShift;
  const span = findSpan(spans, scoreTick);
  const track = score.tracks[first.track];
  const mb = span ? score.masterBars[span.index] : undefined;
  const bars = span && track ? track.staves.map((s) => s.bars[span.index]).filter((b): b is model.Bar => !!b) : [];
  const offset = span ? scoreTick - span.start : 0;
  const isDrums = !!track?.staves[0]?.isPercussion;

  // Metric position.
  let metricDb = 0;
  let beatTicks = QUARTER;
  if (mb) {
    const num = mb.timeSignatureNumerator;
    const den = mb.timeSignatureDenominator;
    beatTicks = (QUARTER * 4) / den;
    if (den >= 8 && num % 3 === 0 && num > 3) beatTicks *= 3; // compound meters: 6/8, 12/8
    if (offset === 0) metricDb = opts.downbeatDb;
    else if (offset % beatTicks === 0) metricDb = opts.beatDb;
    else if (offset % (beatTicks / 2) === 0) metricDb = 0;
    else if (offset % (QUARTER / 2) !== 0) metricDb = opts.weakDb;
  }

  const found = bars.length ? findBeat(bars, offset, first.noteKey) : null;
  const beat = found?.beat ?? null;

  // Pick direction: as written, otherwise alternate on the beat's own grid (at most 8ths).
  let up = false;
  if (!isDrums) {
    if (beat?.pickStroke === model.PickStroke.Up) up = true;
    else if (beat?.pickStroke === model.PickStroke.Down) up = false;
    else {
      const grid = Math.max(1, Math.min(beat ? playedSpan(beat).duration : beatTicks / 2, beatTicks / 2));
      up = offset % grid === 0 && Math.floor(offset / grid) % 2 === 1;
    }
  }

  const bpm = bpmAt(tick);
  const msToTicks = (ms: number) => (ms / 1000) * (bpm / 60) * QUARTER;

  // One timing offset for the whole beat; triangular distribution, mean = half the maximum.
  const maxMs = isDrums ? opts.drumTimingMs : opts.timingMs;
  const beatDelayMs = ((rand(first.track, tick, 0, 1) + rand(first.track, tick, 0, 2)) / 2) * maxMs;
  const beatJitter = rand(first.track, tick, 0, 3) * 2 - 1;

  // Strum chords across the strings, unless alphaTab already does (brush, rasgueado…).
  const special =
    !beat ||
    beat.brushType !== model.BrushType.None ||
    beat.hasRasgueado ||
    beat.isTremolo ||
    beat.notes.some((n) => n.isTrill || n.ornament !== model.NoteOrnament.None);
  const strum = !isDrums && !special && group.length > 1;
  const order = strum ? [...group].sort((a, b) => (up ? b.noteKey - a.noteKey : a.noteKey - b.noteKey)) : group;

  order.forEach((on, i) => {
    const note = beat ? (beat.notes.find((n) => n.calculateRealValue(false, true) === on.noteKey) ?? null) : null;

    let db = metricDb + (beatJitter * 0.7 + (rand(on.track, tick, on.noteKey, 4) * 2 - 1) * 0.3) * opts.velocityJitterDb;
    if (up) db += opts.upstrokeDb;
    if (note?.isPalmMute) db += opts.palmMuteDb;
    on.noteVelocity = Math.max(1, Math.min(127, Math.round(on.noteVelocity * dbToFactor(db))));

    const delayMs = beatDelayMs + (strum ? i * opts.strumMsPerString : 0);
    const len = length.get(on) ?? 0;
    const delay = Math.min(Math.round(msToTicks(delayMs)), Math.floor(len / 2));
    if (delay > 0) on.tick = tick + delay;
  });
}
