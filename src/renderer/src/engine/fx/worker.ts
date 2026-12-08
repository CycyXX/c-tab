import type * as AlphaTab from '@coderline/alphatab';
import { FX_MESSAGE, FX_PLAYBACK_MESSAGE, FxMixer, type ChannelFxList } from './dsp';

/**
 * Runs in alphaTab's synthesizer worker (see the `ctab-synth-fx` plugin in electron.vite.config.ts,
 * which loads this module into alphaTab's worker entry). Adds per-track reverb and delay sends.
 *
 * alphaTab's synthesizer (TinySoundFont, not exported) renders every voice straight into one
 * stereo buffer. This patches it so that, while effects are set, each voice renders into a
 * buffer for its MIDI channel instead; FxMixer then mixes those into the output with each
 * channel's sends. The internals used here are checked first: if they ever change, the patch
 * is skipped and playback simply stays dry.
 *
 * The module receives alphaTab as a parameter: importing '@coderline/alphatab' here would load
 * its main entry, which initializes the worker a second time.
 */

interface Synth {
  outSampleRate: number;
  currentTempo: number;
  outputMode: number;
  _voices: object[];
  _fillWorkingBuffer(buffer: Float32Array | null, pos: number, count: number): unknown;
  __ctabFx?: FxMixer | null;
}

/** General MIDI percussion keys: alphaTab's metronome click, and the claves it plays instead. */
export const METRONOME_CLICK = 33;
export const CLAVES = 75;

interface NoteMethods {
  _metronomeChannel: number;
  channelNoteOn(channel: number, key: number, velocity: number): void;
  channelNoteOff(channel: number, key: number): void;
}

interface Sequencer {
  percussionKeys: Set<number>;
  createStateFromFile(file: unknown): unknown;
}

/**
 * The metronome sounds like claves: its notes on its own channel use the claves key instead of
 * the click (the accent on the first beat, made in metronomeAccent.ts, still applies).
 *
 * alphaTab loads only the drum sounds a song uses, and the click: the sequencer, reading a song,
 * also asks for the claves. Without their samples the synthesizer would play garbage.
 */
export function patchMetronomeSound(proto: Partial<NoteMethods>, sequencer: Partial<Sequencer>): boolean {
  const on = proto.channelNoteOn;
  const off = proto.channelNoteOff;
  const read = sequencer.createStateFromFile;
  if (typeof on !== 'function' || typeof off !== 'function' || typeof read !== 'function') return false;
  sequencer.createStateFromFile = function (this: Sequencer, file) {
    const state = read.call(this, file);
    this.percussionKeys?.add(CLAVES);
    return state;
  };
  const key = (synth: NoteMethods, channel: number, k: number) => (channel === synth._metronomeChannel && k === METRONOME_CLICK ? CLAVES : k);
  proto.channelNoteOn = function (this: NoteMethods, channel, k, velocity) {
    on.call(this, channel, key(this, channel, k), velocity);
  };
  proto.channelNoteOff = function (this: NoteMethods, channel, k) {
    off.call(this, channel, key(this, channel, k));
  };
  return true;
}

interface Voice {
  playingChannel: number;
  render(f: Synth, out: Float32Array, offset: number, count: number, muted: boolean): void;
}

let channels: ChannelFxList = [];
let speed = 1;
const mixers = new Map<Synth, FxMixer>();
/** Diagnostics, readable in the worker's console: whether the patch is in and how much it mixed. */
const status = { installed: false, mixedBlocks: 0, channels: 0 };
(self as unknown as { __ctabSynthFx: typeof status }).__ctabSynthFx = status;

function mixerFor(synth: Synth): FxMixer {
  let m = mixers.get(synth);
  if (!m) {
    m = new FxMixer(synth.outSampleRate || 44100);
    m.setChannels(channels);
    m.speed = speed;
    mixers.set(synth, m);
  }
  return m;
}

function patchVoice(proto: Voice) {
  const render = proto.render;
  proto.render = function (this: Voice, f, out, offset, count, muted) {
    const fx = f.__ctabFx;
    if (!fx) return render.call(this, f, out, offset, count, muted);
    return render.call(this, f, fx.target(this.playingChannel, count), 0, count, muted);
  };
}

export function installSynthFx(alphaTab: typeof AlphaTab) {
  try {
    const stub = () => ({ on: () => () => undefined, off: () => undefined, trigger: () => undefined });
    const output = {
      sampleRate: 44100,
      ready: stub(),
      samplesPlayed: stub(),
      sampleRequest: stub(),
      open: () => undefined,
      play: () => undefined,
      pause: () => undefined,
      destroy: () => undefined,
      addSamples: () => undefined,
      resetSamples: () => undefined,
      activate: () => undefined,
    };
    const probe = new alphaTab.synth.AlphaSynth(output as unknown as AlphaTab.synth.ISynthOutput, 500) as unknown as {
      synthesizer?: Synth;
      sequencer?: object;
    };
    const proto = probe.synthesizer ? (Object.getPrototypeOf(probe.synthesizer) as Synth) : null;
    const sequencer = probe.sequencer ? (Object.getPrototypeOf(probe.sequencer) as Partial<Sequencer>) : null;
    if (!proto || !sequencer || !patchMetronomeSound(proto as unknown as Partial<NoteMethods>, sequencer))
      console.warn('[C-Tab] Metronome keeps its click: unexpected alphaTab synthesizer');
    if (!proto || typeof proto._fillWorkingBuffer !== 'function' || !Array.isArray(probe.synthesizer?._voices)) {
      console.warn('[C-Tab] Track effects unavailable: unexpected alphaTab synthesizer');
      return;
    }

    const fill = proto._fillWorkingBuffer;
    let voicePatched = false;
    proto._fillWorkingBuffer = function (this: Synth, buffer, pos, count) {
      if (!buffer || this.outputMode !== 0) return fill.call(this, buffer, pos, count);
      const fx = mixerFor(this);
      if (!fx.active) return fill.call(this, buffer, pos, count);
      if (!voicePatched && this._voices.length > 0) {
        const vp = Object.getPrototypeOf(this._voices[0]) as Voice;
        if (typeof vp.render === 'function') {
          patchVoice(vp);
          voicePatched = true;
        }
      }
      this.__ctabFx = fx;
      try {
        const result = fill.call(this, buffer, pos, count);
        fx.mix(buffer, pos, count, this.currentTempo);
        status.mixedBlocks++;
        return result;
      } finally {
        this.__ctabFx = null;
      }
    };

    self.addEventListener('message', (e: MessageEvent) => {
      const data = e.data as { cmd?: string; channels?: ChannelFxList; speed?: number; reset?: boolean } | null;
      if (data?.cmd === FX_PLAYBACK_MESSAGE) {
        if (typeof data.speed === 'number' && data.speed > 0) speed = data.speed;
        for (const m of mixers.values()) {
          m.speed = speed;
          if (data.reset) m.reset();
        }
        return;
      }
      if (data?.cmd !== FX_MESSAGE || !Array.isArray(data.channels)) return;
      channels = data.channels;
      status.channels = channels.length;
      for (const m of mixers.values()) m.setChannels(channels);
    });
    status.installed = true;
  } catch (e) {
    console.warn('[C-Tab] Track effects unavailable', e);
  }
}
