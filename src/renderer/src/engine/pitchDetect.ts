/**
 * Pitch detection for the tuner (YIN, de Cheveigné & Kawahara 2002). Plain functions on sample
 * buffers, so they run in tests without a microphone.
 */

export interface Detected {
  /** Frequency in Hz. */
  hz: number;
  /** 0..1: how clearly periodic the sound is (1 = a pure tone). */
  clarity: number;
}

/**
 * The fundamental frequency of a frame, or null for silence and noise. Covers 28 Hz (below the
 * low B of a 5-string bass) to 1400 Hz; the frame must hold at least two periods of the lowest
 * note (about 3500 samples at 48 kHz).
 */
export function detectPitch(frame: Float32Array, sampleRate: number, minHz = 28, maxHz = 1400): Detected | null {
  const n = frame.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += frame[i] * frame[i];
  if (Math.sqrt(sum / n) < 0.004) return null;

  const tauMin = Math.max(2, Math.floor(sampleRate / maxHz));
  const tauMax = Math.min(Math.floor(sampleRate / minHz), Math.floor(n / 2));
  if (tauMax <= tauMin) return null;
  const w = n - tauMax;

  // Difference function, then its cumulative mean normalized form.
  const d = new Float64Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let j = 0; j < w; j++) {
      const diff = frame[j] - frame[j + tau];
      s += diff * diff;
    }
    d[tau] = s;
  }
  const cmnd = new Float64Array(tauMax + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    running += d[tau];
    cmnd[tau] = running > 0 ? (d[tau] * tau) / running : 1;
  }

  // The first dip under the threshold (the shortest period, so not an octave too low), at its
  // lowest point; failing that, the deepest dip.
  const THRESHOLD = 0.15;
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (cmnd[t] < THRESHOLD) {
      while (t + 1 <= tauMax && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) {
    let best = tauMin;
    for (let t = tauMin; t <= tauMax; t++) if (cmnd[t] < cmnd[best]) best = t;
    if (cmnd[best] > 0.35) return null;
    tau = best;
  }

  // Parabolic interpolation between the neighbouring lags, for sub-sample accuracy.
  let exact = tau;
  if (tau > 1 && tau < tauMax) {
    const a = cmnd[tau - 1];
    const b = cmnd[tau];
    const c = cmnd[tau + 1];
    const den = a - 2 * b + c;
    if (den > 0) exact = tau + (a - c) / (2 * den);
  }
  return { hz: sampleRate / exact, clarity: Math.max(0, Math.min(1, 1 - cmnd[tau])) };
}

/** The nearest equal-tempered note (MIDI) to a frequency, and how far off it is in cents. */
export function nearestNote(hz: number, a4 = 440): { midi: number; cents: number } {
  const exact = 69 + 12 * Math.log2(hz / a4);
  const midi = Math.round(exact);
  return { midi, cents: (exact - midi) * 100 };
}

/** The string (index into the tuning, capo included) whose open note is nearest to a pitch. */
export function nearestString(tuning: number[], capo: number, hz: number, a4 = 440): { string: number; cents: number } | null {
  if (!tuning.length) return null;
  const exact = 69 + 12 * Math.log2(hz / a4);
  let best = 0;
  for (let s = 1; s < tuning.length; s++) if (Math.abs(tuning[s] + capo - exact) < Math.abs(tuning[best] + capo - exact)) best = s;
  return { string: best, cents: (exact - (tuning[best] + capo)) * 100 };
}
