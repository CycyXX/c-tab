import type { Track } from '../../model/types';
import { trackEffects } from '../../model/instruments';
import { trackChannels } from '../toAlphaTab';
import { FX_MESSAGE, FX_PLAYBACK_MESSAGE, type ChannelFx, type ChannelFxList, type FilterSpec } from './dsp';

/**
 * Page side of the track effects: sends each MIDI channel's effect settings to
 * alphaTab's synthesizer worker (fx/worker.ts). alphaTab keeps its Worker private, so
 * installWorkerCapture() wraps window.Worker to see it being created. It must run before the
 * AlphaTabApi is created. Sending is cheap and needs no new MIDI, so changes apply during playback.
 */

const workers = new Set<Worker>();
let last: ChannelFxList = [];
let lastSpeed = 1;
let installed = false;

export function installWorkerCapture() {
  if (installed || typeof window === 'undefined' || !('Worker' in window)) return;
  installed = true;
  const Native = window.Worker;
  class CapturingWorker extends Native {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      workers.add(this);
      if (last.length) this.postMessage({ cmd: FX_MESSAGE, channels: last });
      if (lastSpeed !== 1) this.postMessage({ cmd: FX_PLAYBACK_MESSAGE, speed: lastSpeed });
    }
    override terminate() {
      workers.delete(this);
      super.terminate();
    }
  }
  window.Worker = CapturingWorker;
}

type FxTrack = Pick<Track, 'kind' | 'reverb' | 'delay' | 'delayTime' | 'eq' | 'double' | 'drive'> & Partial<Pick<Track, 'program'>>;

/** Band frequencies of the track EQ. */
export const EQ_BANDS = { low: 200, mid: 1000, high: 3000 };

/**
 * Where the High band's 0 dB sits on guitar and bass tracks, relative to the sound bank: the
 * raw samples are too bright, so the slider's centre is 12 dB of treble cut and +12 dB on the
 * slider gives the raw sound. Drums keep the raw sound at 0 dB (cymbals need the highs).
 */
export const HIGH_BASE_DB = -12;

/**
 * Fixed tone corrections per General MIDI program, applied before the track's own EQ.
 * MuseScore General's Clean Guitar has a band of fizz around 16 kHz (about 12 dB above its
 * 8 kHz band, where a real guitar keeps falling off) and a bright edge: roll off above 7 kHz
 * (24 dB/octave) and soften the treble a little.
 */
export const SOUND_VOICING: Record<number, FilterSpec[]> = {
  27: [
    { type: 'highshelf', freq: 2500, gain: -3, q: 0.707 },
    { type: 'lowpass', freq: 7000, gain: 0, q: 0.6 },
    { type: 'lowpass', freq: 7000, gain: 0, q: 0.6 },
  ],
};

/** The filters for a track: its sound's voicing, then its EQ (bands with no effect are left out). */
export function trackFilters(t: FxTrack): FilterSpec[] {
  const { eq } = trackEffects(t);
  const drums = t.kind === 'drums';
  const out: FilterSpec[] = drums || t.program === undefined ? [] : [...(SOUND_VOICING[t.program] ?? [])];
  const high = eq.high + (drums ? 0 : HIGH_BASE_DB);
  if (eq.low) out.push({ type: 'lowshelf', freq: EQ_BANDS.low, gain: eq.low, q: 0.707 });
  if (eq.mid) out.push({ type: 'peaking', freq: EQ_BANDS.mid, gain: eq.mid, q: 0.9 });
  if (high) out.push({ type: 'highshelf', freq: EQ_BANDS.high, gain: high, q: 0.707 });
  return out;
}

/** Effect settings per MIDI channel for the given tracks. */
export function channelEffects(tracks: FxTrack[]): ChannelFxList {
  const channels = trackChannels(tracks);
  const list: ChannelFxList = [];
  tracks.forEach((t, i) => {
    const { reverb, delay, delayBeats, double, drive } = trackEffects(t);
    const fx: ChannelFx = { reverb, delay, delayBeats, filters: trackFilters(t) };
    if (double > 0 && t.kind !== 'drums') Object.assign(fx, { double, seed: i });
    if (drive > 0 && t.kind !== 'drums') fx.drive = drive;
    const { primary, secondary } = channels[i];
    list.push([primary, fx]);
    if (secondary !== primary) list.push([secondary, fx]);
  });
  return list;
}

export function sendTrackEffects(tracks: FxTrack[]) {
  const list = channelEffects(tracks);
  if (JSON.stringify(list) === JSON.stringify(last)) return;
  last = list;
  for (const w of workers) w.postMessage({ cmd: FX_MESSAGE, channels: list });
}

/** Tells the effects the playback speed (delay times follow it). */
export function sendPlaybackSpeed(speed: number) {
  if (speed === lastSpeed) return;
  lastSpeed = speed;
  for (const w of workers) w.postMessage({ cmd: FX_PLAYBACK_MESSAGE, speed });
}

/** Clears echoes and reverb tails, so they do not sound on after a stop or a jump. */
export function resetEffects() {
  for (const w of workers) w.postMessage({ cmd: FX_PLAYBACK_MESSAGE, reset: true });
}
