/**
 * Track effects (reverb and delay sends) that run inside alphaTab's synthesizer worker.
 * Plain TypeScript without DOM or alphaTab imports, so it runs in the worker and in tests.
 */

/** Message the page posts to the synthesizer worker with the effect settings per MIDI channel. */
export const FX_MESSAGE = 'ctab.synthFx';
/** Message with the playback speed (delay times follow it) and/or a request to clear effect tails. */
export const FX_PLAYBACK_MESSAGE = 'ctab.synthFxPlayback';

const finite = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback);

export type FilterType = 'lowshelf' | 'highshelf' | 'peaking' | 'lowpass' | 'highpass';

export interface FilterSpec {
  type: FilterType;
  /** Hz */
  freq: number;
  /** dB (shelves and peaking) */
  gain: number;
  q: number;
}

export interface ChannelFx {
  /** Reverb send 0..1. */
  reverb: number;
  /** Delay level 0..1. */
  delay: number;
  /** Delay time in quarter notes (1 = quarter, 0.75 = dotted 8th, 0.5 = 8th…). */
  delayBeats: number;
  /** EQ and tone filters, applied in order before the sends. */
  filters: FilterSpec[];
  /** Double-tracking 0..1 (missing = 0). */
  double?: number;
  /** Varies the doubled take's drift; a track's channels share it. */
  seed?: number;
  /** Amp drive 0..1 (missing = 0, no amp). */
  drive?: number;
}

export type ChannelFxList = [channel: number, fx: ChannelFx][];

// ------------------------------------------------------------------ EQ (biquad filters)

/** Coefficients after Robert Bristow-Johnson's Audio EQ Cookbook, normalized by a0. */
export function biquadCoefficients(f: FilterSpec, sampleRate: number): [number, number, number, number, number] {
  // Out-of-range or broken values (e.g. a hand-edited song) must not make the filter unstable.
  const freq = Math.max(10, Math.min(finite(f.freq, 1000), sampleRate * 0.45));
  const gain = Math.max(-36, Math.min(36, finite(f.gain, 0)));
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const A = Math.pow(10, gain / 40);
  const alpha = sin / (2 * Math.max(0.1, finite(f.q, 0.707)));
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  switch (f.type) {
    case 'peaking':
      b0 = 1 + alpha * A;
      b1 = -2 * cos;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cos;
      a2 = 1 - alpha / A;
      break;
    case 'lowshelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cos + s);
      b1 = 2 * A * (A - 1 - (A + 1) * cos);
      b2 = A * (A + 1 - (A - 1) * cos - s);
      a0 = A + 1 + (A - 1) * cos + s;
      a1 = -2 * (A - 1 + (A + 1) * cos);
      a2 = A + 1 + (A - 1) * cos - s;
      break;
    }
    case 'highshelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cos + s);
      b1 = -2 * A * (A - 1 + (A + 1) * cos);
      b2 = A * (A + 1 + (A - 1) * cos - s);
      a0 = A + 1 - (A - 1) * cos + s;
      a1 = 2 * (A - 1 - (A + 1) * cos);
      a2 = A + 1 - (A - 1) * cos - s;
      break;
    }
    case 'lowpass':
      b0 = (1 - cos) / 2;
      b1 = 1 - cos;
      b2 = (1 - cos) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cos;
      a2 = 1 - alpha;
      break;
    case 'highpass':
      b0 = (1 + cos) / 2;
      b1 = -(1 + cos);
      b2 = (1 + cos) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cos;
      a2 = 1 - alpha;
      break;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

/** A chain of stereo biquad filters, processing interleaved stereo in place. */
export class FilterChain {
  private readonly coef: [number, number, number, number, number][];
  /** Per filter: x1, x2, y1, y2 for left, then for right. */
  private readonly state: Float64Array;

  constructor(filters: FilterSpec[], sampleRate: number) {
    this.coef = filters.map((f) => biquadCoefficients(f, sampleRate));
    this.state = new Float64Array(filters.length * 8);
  }

  get empty() {
    return this.coef.length === 0;
  }

  reset() {
    this.state.fill(0);
  }

  process(buf: Float32Array, frames: number) {
    const st = this.state;
    for (let f = 0; f < this.coef.length; f++) {
      const [b0, b1, b2, a1, a2] = this.coef[f];
      for (let ch = 0; ch < 2; ch++) {
        const o = f * 8 + ch * 4;
        let x1 = st[o];
        let x2 = st[o + 1];
        let y1 = st[o + 2];
        let y2 = st[o + 3];
        for (let i = ch; i < frames * 2; i += 2) {
          const x = buf[i];
          const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
          x2 = x1;
          x1 = x;
          y2 = y1;
          y1 = y;
          buf[i] = y;
        }
        st[o] = x1;
        st[o + 1] = x2;
        st[o + 2] = y1;
        st[o + 3] = y2;
      }
    }
    // A NaN would otherwise stay in the state for good: start again from rest.
    if (!st.every(Number.isFinite)) {
      this.reset();
      buf.fill(0, 0, frames * 2);
    }
  }
}

// ------------------------------------------------------------------ reverb (Freeverb)

class Comb {
  private readonly buf: Float32Array;
  private idx = 0;
  private store = 0;
  constructor(size: number) {
    this.buf = new Float32Array(Math.max(1, size));
  }
  process(input: number, feedback: number, damp: number): number {
    const out = this.buf[this.idx];
    this.store = out * (1 - damp) + this.store * damp;
    this.buf[this.idx] = input + this.store * feedback;
    if (++this.idx >= this.buf.length) this.idx = 0;
    return out;
  }
}

class Allpass {
  private readonly buf: Float32Array;
  private idx = 0;
  constructor(size: number) {
    this.buf = new Float32Array(Math.max(1, size));
  }
  process(input: number): number {
    const b = this.buf[this.idx];
    this.buf[this.idx] = input + b * 0.5;
    if (++this.idx >= this.buf.length) this.idx = 0;
    return b - input;
  }
}

const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASSES = [556, 441, 341, 225];
const SPREAD = 23;

/** Stereo room reverb after Jezar's Freeverb, with a short pre-delay and a low cut on its input. */
export class Reverb {
  private readonly combL: Comb[];
  private readonly combR: Comb[];
  private readonly apL: Allpass[];
  private readonly apR: Allpass[];
  private readonly pre: Float32Array;
  private preIdx = 0;
  private hpIn = 0;
  private hpOut = 0;
  private readonly hpCoef: number;
  feedback = 0.28 * 0.75 + 0.7;
  damp = 0.25;
  /** Output gain: at a send of 1 the reverb is about as loud as the dry signal. */
  gain = 1.3;

  constructor(sampleRate: number) {
    const s = sampleRate / 44100;
    this.combL = COMBS.map((n) => new Comb(Math.round(n * s)));
    this.combR = COMBS.map((n) => new Comb(Math.round((n + SPREAD) * s)));
    this.apL = ALLPASSES.map((n) => new Allpass(Math.round(n * s)));
    this.apR = ALLPASSES.map((n) => new Allpass(Math.round((n + SPREAD) * s)));
    this.pre = new Float32Array(Math.max(1, Math.round(sampleRate * 0.015)));
    this.hpCoef = Math.exp((-2 * Math.PI * 150) / sampleRate);
  }

  /** Adds the reverb of the interleaved stereo `send` (frames long) to `out` at float index `pos`. */
  process(send: Float32Array, frames: number, out: Float32Array, pos: number) {
    for (let i = 0; i < frames; i++) {
      let x = (send[i * 2] + send[i * 2 + 1]) * 0.015;
      // Low cut, so bass and kick do not make the room boom.
      const hp = this.hpCoef * (this.hpOut + x - this.hpIn);
      this.hpIn = x;
      this.hpOut = hp;
      x = this.pre[this.preIdx];
      this.pre[this.preIdx] = hp;
      if (++this.preIdx >= this.pre.length) this.preIdx = 0;

      let l = 0;
      let r = 0;
      for (let c = 0; c < this.combL.length; c++) {
        l += this.combL[c].process(x, this.feedback, this.damp);
        r += this.combR[c].process(x, this.feedback, this.damp);
      }
      for (let a = 0; a < this.apL.length; a++) {
        l = this.apL[a].process(l);
        r = this.apR[a].process(r);
      }
      out[pos + i * 2] += l * this.gain;
      out[pos + i * 2 + 1] += r * this.gain;
    }
  }
}

// ------------------------------------------------------------------ delay

/** Stereo delay whose repeats swap sides (ping-pong) and get darker each time. */
export class PingPongDelay {
  private readonly l: Float32Array;
  private readonly r: Float32Array;
  private idx = 0;
  private lpL = 0;
  private lpR = 0;
  feedback = 0.38;
  private readonly sampleRate: number;

  constructor(sampleRate: number, maxSeconds = 4) {
    this.sampleRate = sampleRate;
    const n = Math.max(2, Math.ceil(sampleRate * maxSeconds));
    this.l = new Float32Array(n);
    this.r = new Float32Array(n);
  }

  get maxSamples() {
    return this.l.length - 1;
  }

  /**
   * Feeds `input` (interleaved stereo, or null for silence) and adds the echoes times `level`
   * to `out` at `pos`, and times `send` to `reverbSend`.
   */
  process(
    input: Float32Array | null,
    frames: number,
    delaySeconds: number,
    level: number,
    out: Float32Array,
    pos: number,
    reverbSend: Float32Array,
    send: number,
  ) {
    const size = this.l.length;
    const d = Math.max(1, Math.min(this.maxSamples, Math.round(delaySeconds * this.sampleRate)));
    const fb = this.feedback;
    for (let i = 0; i < frames; i++) {
      let read = this.idx - d;
      if (read < 0) read += size;
      const dl = this.l[read];
      const dr = this.r[read];
      this.lpL += 0.45 * (dl - this.lpL);
      this.lpR += 0.45 * (dr - this.lpR);
      const inL = input ? input[i * 2] : 0;
      const inR = input ? input[i * 2 + 1] : 0;
      this.l[this.idx] = inL + this.lpR * fb;
      this.r[this.idx] = inR + this.lpL * fb;
      if (++this.idx >= size) this.idx = 0;
      const wl = dl * level;
      const wr = dr * level;
      out[pos + i * 2] += wl;
      out[pos + i * 2 + 1] += wr;
      if (send > 0) {
        reverbSend[i * 2] += wl * send;
        reverbSend[i * 2 + 1] += wr * send;
      }
    }
  }
}

// ------------------------------------------------------------------ doubler

/**
 * Fakes a double-tracked guitar: the right side is replaced by a copy that lags 18–26 ms
 * behind and drifts slowly, so its timing (and, very slightly, its pitch: at most about
 * 6 cents) never quite matches the left side, like a second take panned to the other side.
 * It works on the channel's own sound, so mute, solo, volume and pan still apply.
 *
 * The amount scales how far the copy lags and drifts. The right side is always the copy alone:
 * mixing it with the original would add the two a few ms apart, which sounds like a flanger.
 */
export class Doubler {
  private readonly buf: Float32Array;
  private idx = 0;
  private readonly phase1: number;
  private readonly phase2: number;
  private readonly sampleRate: number;
  /** Frames of the delayed copy still to play after the channel fell silent. */
  tail = 0;

  constructor(sampleRate: number, seed = 0) {
    this.sampleRate = sampleRate;
    this.buf = new Float32Array(Math.ceil(sampleRate * 0.04) + 2);
    this.phase1 = (seed * 2.399) % (2 * Math.PI);
    this.phase2 = (seed * 1.618 + 1) % (2 * Math.PI);
  }

  /** Delay of the copy at time `t` seconds. */
  delayAt(t: number) {
    return 0.022 + 0.0025 * Math.sin(2 * Math.PI * 0.11 * t + this.phase1) + 0.001 * Math.sin(2 * Math.PI * 0.29 * t + this.phase2);
  }

  /**
   * In place on interleaved stereo. `time` is the block's start in seconds on a clock shared by
   * a track's channels; `hasInput` is false when the block is only the tail.
   */
  process(s: Float32Array, frames: number, amount: number, hasInput: boolean, time: number) {
    const size = this.buf.length;
    const sr = this.sampleRate;
    const depth = Math.max(0, Math.min(1, amount));
    for (let i = 0; i < frames; i++) {
      const x = s[i * 2 + 1];
      this.buf[this.idx] = x;
      let rp = this.idx - depth * this.delayAt(time + i / sr) * sr;
      if (rp < 0) rp += size;
      const i0 = Math.floor(rp);
      const frac = rp - i0;
      const y = this.buf[i0] * (1 - frac) + this.buf[i0 + 1 === size ? 0 : i0 + 1] * frac;
      s[i * 2 + 1] = y;
      if (++this.idx >= size) this.idx = 0;
    }
    this.tail = hasInput ? size : Math.max(0, this.tail - frames);
  }
}

// ------------------------------------------------------------------ amp

/**
 * A simple guitar amp: the low end is tightened, the signal driven into a soft clipper
 * (slightly asymmetric, which adds the even harmonics of a tube stage), then through a speaker
 * cabinet: a little low thump, scooped low mids and a steep roll-off above about 5 kHz, which
 * also removes the harsh, fizzy part of the clipping.
 *
 * The level is evened out: a note at a typical level comes out about as loud at any drive, so
 * turning up the drive changes the sound, not the volume.
 */
export class Amp {
  private pre: FilterChain;
  private cab: FilterChain;
  private drive = -1;
  private gain = 1;
  private bias = 0;
  private makeup = 1;
  private readonly sampleRate: number;

  /** The typical level of a note from the synthesizer, kept at the output. */
  static readonly LEVEL = 0.25;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
    this.pre = new FilterChain([], sampleRate);
    this.cab = new FilterChain(Amp.cabinet(), sampleRate);
  }

  static cabinet(): FilterSpec[] {
    return [
      // Also removes the DC the asymmetric clipping adds.
      { type: 'highpass', freq: 30, gain: 0, q: 0.7 },
      { type: 'peaking', freq: 110, gain: 3, q: 0.9 },
      { type: 'peaking', freq: 500, gain: -4, q: 0.8 },
      { type: 'peaking', freq: 2200, gain: 2, q: 1.2 },
      { type: 'lowpass', freq: 5200, gain: 0, q: 0.7 },
      { type: 'lowpass', freq: 5200, gain: 0, q: 0.7 },
    ];
  }

  private set(drive: number) {
    this.drive = drive;
    // 1x … 100x: from a warm edge (5x at 20 %) through crunch (26x at 50 %) to high gain.
    this.gain = 1 + 99 * drive * drive;
    this.bias = 0.15 * drive;
    // So that a note at LEVEL comes out at about LEVEL.
    const L = Amp.LEVEL;
    this.makeup = L / (Math.tanh(this.gain * L + this.bias) - Math.tanh(this.bias));
    // More drive, tighter low end (a tube screamer in front of the amp does this).
    this.pre = new FilterChain([{ type: 'highpass', freq: 40 + 160 * drive, gain: 0, q: 0.5 }], this.sampleRate);
  }

  reset() {
    this.pre.reset();
    this.cab.reset();
  }

  /** In place on interleaved stereo. */
  process(s: Float32Array, frames: number, drive: number) {
    const d = Math.max(0, Math.min(1, Number.isFinite(drive) ? drive : 0));
    if (d !== this.drive) this.set(d);
    this.pre.process(s, frames);
    const { gain, bias, makeup } = this;
    const off = Math.tanh(bias);
    for (let i = 0; i < frames * 2; i++) s[i] = (Math.tanh(gain * s[i] + bias) - off) * makeup;
    this.cab.process(s, frames);
  }
}

// ------------------------------------------------------------------ mixer

/**
 * Collects the synthesizer's voices per MIDI channel for one block, then mixes them into the
 * output with each channel's reverb send and delay.
 */
export class FxMixer {
  private fx = new Map<number, ChannelFx>();
  private readonly scratch = new Map<number, Float32Array>();
  private readonly used = new Set<number>();
  private readonly delays = new Map<number, PingPongDelay>();
  private reverb: Reverb;
  private readonly filters = new Map<number, { key: string; chain: FilterChain }>();
  private send = new Float32Array(0);
  private anyReverb = false;
  private anyDelay = false;
  private anyFilter = false;
  private anyDouble = false;
  private anyDrive = false;
  private readonly amps = new Map<number, Amp>();
  /** Seconds mixed so far (drives the doublers' drift). */
  private time = 0;
  private readonly doublers = new Map<number, Doubler>();
  private readonly sampleRate: number;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
    this.reverb = new Reverb(sampleRate);
  }

  /** Playback speed (1 = 100 %): delay times follow the tempo the song is heard at. */
  speed = 1;

  /** Clears every echo, reverb tail and filter state (after a stop or a jump in the song). */
  reset() {
    this.delays.clear();
    this.doublers.clear();
    this.reverb = new Reverb(this.sampleRate);
    for (const f of this.filters.values()) f.chain.reset();
    for (const a of this.amps.values()) a.reset();
  }

  setChannels(list: ChannelFxList) {
    this.fx = new Map(list);
    const hadReverb = this.anyReverb;
    this.anyReverb = list.some(([, f]) => f.reverb > 0);
    // A reverb switched off and on again starts empty, not with the tail it stopped on.
    if (this.anyReverb && !hadReverb) this.reverb = new Reverb(this.sampleRate);
    this.anyDelay = list.some(([, f]) => f.delay > 0);
    this.anyFilter = list.some(([, f]) => f.filters?.length > 0);
    this.anyDouble = list.some(([, f]) => (f.double ?? 0) > 0);
    this.anyDrive = list.some(([, f]) => (f.drive ?? 0) > 0);
    for (const ch of [...this.amps.keys()]) if (!(this.fx.get(ch)?.drive ?? 0)) this.amps.delete(ch);
    for (const ch of [...this.delays.keys()]) if (!(this.fx.get(ch)?.delay ?? 0)) this.delays.delete(ch);
    for (const ch of [...this.doublers.keys()]) if (!(this.fx.get(ch)?.double ?? 0)) this.doublers.delete(ch);
    // Keep a channel's filter state when its settings did not change (no clicks).
    for (const ch of [...this.filters.keys()]) if (!this.fx.has(ch)) this.filters.delete(ch);
    for (const [ch, f] of list) {
      const specs = f.filters ?? [];
      const key = JSON.stringify(specs);
      if (this.filters.get(ch)?.key !== key) this.filters.set(ch, { key, chain: new FilterChain(specs, this.sampleRate) });
    }
  }

  /** False when no channel has an effect: the synthesizer can render straight to its output. */
  get active() {
    return this.anyReverb || this.anyDelay || this.anyFilter || this.anyDouble || this.anyDrive;
  }

  /** The buffer a voice on `channel` renders into during the current block. */
  target(channel: number, frames: number): Float32Array {
    let b = this.scratch.get(channel);
    if (!b || b.length < frames * 2) {
      b = new Float32Array(frames * 2);
      this.scratch.set(channel, b);
    }
    if (!this.used.has(channel)) {
      b.fill(0, 0, frames * 2);
      this.used.add(channel);
    }
    return b;
  }

  /** Mixes the block's channel buffers into `out` (interleaved stereo, at float index `pos`). */
  mix(out: Float32Array, pos: number, frames: number, bpm: number) {
    const n = frames * 2;
    if (this.send.length < n) this.send = new Float32Array(n);
    const send = this.send;
    send.fill(0, 0, n);

    // A doubled channel that fell silent still has its delayed copy to play out.
    const tailOnly = new Set<number>();
    for (const [ch, d] of this.doublers) {
      if (this.used.has(ch) || d.tail <= 0) continue;
      this.target(ch, frames);
      tailOnly.add(ch);
    }

    // Channels that fell silent start their filters from rest next time.
    if (this.anyFilter) for (const [ch, f] of this.filters) if (!this.used.has(ch)) f.chain.reset();
    for (const [ch, a] of this.amps) if (!this.used.has(ch)) a.reset();

    for (const ch of this.used) {
      const s = this.scratch.get(ch)!;
      // Amp first: the track's EQ then shapes the amp's sound, as it would on a mixing desk.
      const drive = this.fx.get(ch)?.drive ?? 0;
      if (drive > 0 && !tailOnly.has(ch)) {
        let a = this.amps.get(ch);
        if (!a) this.amps.set(ch, (a = new Amp(this.sampleRate)));
        a.process(s, frames, drive);
      }
      const chain = this.filters.get(ch)?.chain;
      if (chain && !chain.empty) chain.process(s, frames);
      const dbl = this.fx.get(ch)?.double ?? 0;
      if (dbl > 0) {
        let d = this.doublers.get(ch);
        if (!d) this.doublers.set(ch, (d = new Doubler(this.sampleRate, (this.fx.get(ch)?.seed ?? ch) + 1)));
        d.process(s, frames, Math.min(1, dbl), !tailOnly.has(ch), this.time);
      }
      const r = this.fx.get(ch)?.reverb ?? 0;
      for (let i = 0; i < n; i++) out[pos + i] += s[i];
      if (r > 0) for (let i = 0; i < n; i++) send[i] += s[i] * r;
    }

    if (this.anyDelay) {
      const heard = (bpm > 0 ? bpm : 120) * (this.speed > 0 ? this.speed : 1);
      const beat = 60 / heard;
      for (const [ch, f] of this.fx) {
        if (f.delay <= 0) continue;
        let d = this.delays.get(ch);
        if (!d) this.delays.set(ch, (d = new PingPongDelay(this.sampleRate)));
        const input = this.used.has(ch) ? this.scratch.get(ch)! : null;
        d.process(input, frames, beat * f.delayBeats, f.delay * 0.7, out, pos, send, f.reverb);
      }
    }

    if (this.anyReverb) this.reverb.process(send, frames, out, pos);
    this.used.clear();
    this.time += frames / this.sampleRate;
  }
}
