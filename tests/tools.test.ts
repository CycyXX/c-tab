import { describe, expect, it } from 'vitest';
import { detectPitch, nearestNote, nearestString } from '../src/renderer/src/engine/pitchDetect';
import { findScales, scaleDegree, scaleLabel, scaleNotes } from '../src/renderer/src/model/scales';

const SR = 48000;
/** A plucked-string-like tone: harmonics falling off, the 2nd stronger than the fundamental. */
function tone(hz: number, n = 4096, opts: { noise?: number; strongSecond?: boolean } = {}) {
  const buf = new Float32Array(n);
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let v = 0;
    for (let h = 1; h <= 8; h++) v += (Math.sin(2 * Math.PI * hz * h * t + h) * (h === 2 && opts.strongSecond ? 1.4 : 1)) / h;
    buf[i] = v * 0.2 + (opts.noise ?? 0) * rand();
  }
  return buf;
}
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

describe('tuner pitch detection', () => {
  it('finds the pitch of every string within a cent', () => {
    // Low B of a 5-string bass, drop A of a 7-string, guitar strings, a high fret.
    for (const hz of [30.87, 41.2, 55, 82.41, 110, 146.83, 196, 246.94, 329.63, 659.26, 1046.5]) {
      const r = detectPitch(tone(hz), SR)!;
      expect(r, `${hz} Hz`).not.toBeNull();
      expect(Math.abs(cents(r.hz, hz)), `${hz} Hz`).toBeLessThan(1);
      expect(r.clarity).toBeGreaterThan(0.8);
    }
  });

  it('is not fooled into the octave by a strong second harmonic, or thrown by some noise', () => {
    const r = detectPitch(tone(82.41, 4096, { strongSecond: true, noise: 0.02 }), SR)!;
    expect(Math.abs(cents(r.hz, 82.41))).toBeLessThan(3);
  });

  it('gives nothing for silence or noise', () => {
    expect(detectPitch(new Float32Array(4096), SR)).toBeNull();
    let seed = 7;
    const noise = Float32Array.from({ length: 4096 }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.5);
    expect(detectPitch(noise, SR)).toBeNull();
  });

  it('names the note and the nearest string', () => {
    expect(nearestNote(440)).toEqual({ midi: 69, cents: 0 });
    const flat = nearestNote(110 * Math.pow(2, -10 / 1200));
    expect(flat.midi).toBe(45);
    expect(flat.cents).toBeCloseTo(-10, 5);
    expect(nearestNote(442, 442).cents).toBeCloseTo(0, 5);
    const std = [64, 59, 55, 50, 45, 40];
    expect(nearestString(std, 0, 83)!.string).toBe(5);
    expect(nearestString(std, 0, 196)!.string).toBe(2);
    // With a capo on 2, the low string sounds F#.
    const capo = nearestString(std, 2, 92.5)!;
    expect(capo.string).toBe(5);
    expect(Math.abs(capo.cents)).toBeLessThan(1);
  });
});

describe('scales', () => {
  it('lists the notes and degrees of a scale', () => {
    expect(scaleNotes({ root: 9, scale: 'minorPenta' })).toEqual([9, 0, 2, 4, 7]);
    expect(scaleLabel({ root: 9, scale: 'minorPenta' })).toBe('A Minor pentatonic');
    expect(scaleDegree({ root: 9, scale: 'minorPenta' }, 45)).toBe(0);
    expect(scaleDegree({ root: 9, scale: 'minorPenta' }, 48)).toBe(1);
    expect(scaleDegree({ root: 9, scale: 'minorPenta' }, 46)).toBe(-1);
  });

  it('finds the scales that fit some notes, closest fit first', () => {
    // A minor pentatonic riff: A C D E G.
    const r = findScales([45, 48, 50, 52, 55, 57], 45);
    expect(r[0]).toMatchObject({ root: 9, scale: 'minorPenta', extra: 0 });
    // C major pentatonic is the same notes; with C as the tonic it comes first.
    expect(findScales([48, 50, 52, 55, 57], 48)[0]).toMatchObject({ root: 0, scale: 'majorPenta' });
    // An F# makes it Dorian rather than natural minor.
    const dorian = findScales([57, 59, 60, 62, 64, 66, 67], 57);
    expect(dorian[0]).toMatchObject({ root: 9, scale: 'dorian', extra: 0 });
    expect(findScales([])).toEqual([]);
  });
});
