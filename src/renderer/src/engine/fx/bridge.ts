import type { Track } from '../../model/types';
import { trackEffects } from '../../model/instruments';
import { trackChannels } from '../toAlphaTab';
import { FX_MESSAGE, type ChannelFxList, type FilterSpec } from './dsp';

/**
 * Page side of the track effects: sends each MIDI channel's reverb and delay settings to
 * alphaTab's synthesizer worker (fx/worker.ts). alphaTab keeps its Worker private, so
 * installWorkerCapture() wraps window.Worker to see it being created. It must run before the
 * AlphaTabApi is created. Sending is cheap and needs no new MIDI, so changes apply during playback.
 */

const workers = new Set<Worker>();
let last: ChannelFxList = [];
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
    }
    override terminate() {
      workers.delete(this);
      super.terminate();
    }
  }
  window.Worker = CapturingWorker;
}

type FxTrack = Pick<Track, 'kind' | 'reverb' | 'delay' | 'delayTime' | 'eq'> & Partial<Pick<Track, 'program'>>;

/** Band frequencies of the track EQ. */
export const EQ_BANDS = { low: 200, mid: 1000, high: 3000 };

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

/** The filters for a track: its sound's voicing, then its EQ (bands at 0 dB are left out). */
export function trackFilters(t: FxTrack): FilterSpec[] {
  const { eq } = trackEffects(t);
  const out: FilterSpec[] = t.kind === 'drums' || t.program === undefined ? [] : [...(SOUND_VOICING[t.program] ?? [])];
  if (eq.low) out.push({ type: 'lowshelf', freq: EQ_BANDS.low, gain: eq.low, q: 0.707 });
  if (eq.mid) out.push({ type: 'peaking', freq: EQ_BANDS.mid, gain: eq.mid, q: 0.9 });
  if (eq.high) out.push({ type: 'highshelf', freq: EQ_BANDS.high, gain: eq.high, q: 0.707 });
  return out;
}

/** Effect settings per MIDI channel for the given tracks. */
export function channelEffects(tracks: FxTrack[]): ChannelFxList {
  const channels = trackChannels(tracks);
  const list: ChannelFxList = [];
  tracks.forEach((t, i) => {
    const { reverb, delay, delayBeats } = trackEffects(t);
    const fx = { reverb, delay, delayBeats, filters: trackFilters(t) };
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
