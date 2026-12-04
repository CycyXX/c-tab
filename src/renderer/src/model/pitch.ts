const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** MIDI pitch to a name like "E2" (MIDI 40). Octave numbers follow scientific pitch (C4 = 60). */
export function pitchName(midi: number, withOctave = true, flats = false): string {
  const names = flats ? FLAT_NAMES : SHARP_NAMES;
  const name = names[((midi % 12) + 12) % 12];
  return withOctave ? `${name}${Math.floor(midi / 12) - 1}` : name;
}

/** Parses "E2", "F#1", "Bb3", "eb2" into a MIDI pitch. Returns null if invalid. */
export function parsePitch(text: string): number | null {
  const m = /^\s*([A-Ga-g])([#b]?)(-?\d)\s*$/.exec(text);
  if (!m) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase() as 'C'];
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  const midi = (Number(m[3]) + 1) * 12 + base + acc;
  return midi >= 0 && midi <= 127 ? midi : null;
}

/** Sounding pitch of a fretted note (capo is applied by alphaTab/playback on top of this). */
export function notePitch(tuning: number[], string: number, fret: number): number {
  return tuning[string] + fret;
}

export const MAX_FRET = 30;

/**
 * Finds the fret for a pitch on a given string, or null if it does not fit.
 */
export function fretFor(tuning: number[], string: number, pitch: number, maxFret = MAX_FRET): number | null {
  const fret = pitch - tuning[string];
  return fret >= 0 && fret <= maxFret ? fret : null;
}

/**
 * Places a set of pitches on a tuning: each pitch gets a different string, preferring
 * the string whose fret is closest to `preferredFret` (keeps fingering compact).
 * Returns null for pitches that cannot be placed.
 */
export function placePitches(
  tuning: number[],
  pitches: number[],
  preferredStrings: (number | undefined)[] = [],
  preferredFret = 5,
  maxFret = MAX_FRET,
): ({ string: number; fret: number } | null)[] {
  // Exhaustive search (at most 9 strings): place as many notes as possible, then minimise
  // the cost (distance from the preferred fret, leaving the preferred string, fret spread).
  const options = pitches.map((p, i) => {
    const opts: { string: number; fret: number; cost: number }[] = [];
    for (let s = 0; s < tuning.length; s++) {
      const f = fretFor(tuning, s, p, maxFret);
      if (f === null) continue;
      const pref = preferredStrings[i];
      opts.push({ string: s, fret: f, cost: Math.abs(f - preferredFret) + (pref !== undefined && pref !== s ? 6 : 0) });
    }
    return opts.sort((a, b) => a.cost - b.cost);
  });
  // Most constrained notes first.
  const order = pitches.map((_, i) => i).sort((a, b) => options[a].length - options[b].length);
  let best: { placed: number; cost: number; assign: ({ string: number; fret: number } | null)[] } | null = null;
  const assign: ({ string: number; fret: number } | null)[] = pitches.map(() => null);
  const used = new Set<number>();
  let steps = 0;
  const search = (k: number, placed: number, cost: number) => {
    if (++steps > 20000) return;
    if (best && placed + (order.length - k) < best.placed) return;
    if (best && placed + (order.length - k) === best.placed && cost >= best.cost) return;
    if (k === order.length) {
      const frets = assign.filter((a) => a && a.fret > 0).map((a) => a!.fret);
      const spread = frets.length ? Math.max(...frets) - Math.min(...frets) : 0;
      const total = cost + spread;
      if (!best || placed > best.placed || (placed === best.placed && total < best.cost))
        best = { placed, cost: total, assign: assign.map((a) => (a ? { ...a } : null)) };
      return;
    }
    const i = order[k];
    for (const o of options[i]) {
      if (used.has(o.string)) continue;
      used.add(o.string);
      assign[i] = { string: o.string, fret: o.fret };
      search(k + 1, placed + 1, cost + o.cost);
      used.delete(o.string);
      assign[i] = null;
    }
    search(k + 1, placed, cost);
  };
  search(0, 0, 0);
  return best ? (best as { assign: ({ string: number; fret: number } | null)[] }).assign : assign;
}
