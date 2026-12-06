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
    const probe = new alphaTab.synth.AlphaSynth(output as unknown as AlphaTab.synth.ISynthOutput, 500) as unknown as { synthesizer?: Synth };
    const proto = probe.synthesizer ? (Object.getPrototypeOf(probe.synthesizer) as Synth) : null;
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
