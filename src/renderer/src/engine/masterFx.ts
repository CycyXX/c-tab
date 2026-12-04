/**
 * Master effects for the synthesizer: room reverb, gentle compression and a limiter.
 *
 * alphaTab creates its own AudioContext and connects its output straight to
 * `context.destination`, with no way to insert effects. installMasterFx() replaces
 * window.AudioContext with a subclass whose `destination` is the input of our effect chain,
 * which then feeds the real destination. It must run before the AlphaTabApi is created.
 * The reference recording plays through an <audio> element and is not affected.
 */

interface Chain {
  dry: GainNode;
  send: GainNode;
}

const chains = new Set<Chain>();
let reverbAmount = 0.25;
let installed = false;

/** Reverb amount 0 (dry) … 1. Applies at once to sound that is playing. */
export function setReverb(amount: number) {
  reverbAmount = Math.max(0, Math.min(1, amount));
  for (const c of chains) applyReverb(c);
}

export function getReverb() {
  return reverbAmount;
}

function applyReverb(c: Chain) {
  // Keep the overall level roughly constant as the reverb gets louder.
  c.send.gain.value = reverbAmount * 0.8;
  c.dry.gain.value = 1 - reverbAmount * 0.25;
}

export function installMasterFx() {
  if (installed || typeof window === 'undefined' || !('AudioContext' in window)) return;
  installed = true;
  const Native = window.AudioContext;
  const nativeDestination = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination')?.get;
  if (!nativeDestination) return;
  const inputs = new WeakMap<AudioContext, AudioNode>();
  const chainOf = new WeakMap<AudioContext, Chain>();

  class FxAudioContext extends Native {
    override close(): Promise<void> {
      const c = chainOf.get(this);
      if (c) chains.delete(c);
      return super.close();
    }
  }
  Object.defineProperty(FxAudioContext.prototype, 'destination', {
    configurable: true,
    get(this: AudioContext) {
      const real = nativeDestination.call(this) as AudioDestinationNode;
      let input = inputs.get(this);
      if (!input) {
        try {
          const { input: i, chain } = buildChain(this, real);
          input = i;
          chainOf.set(this, chain);
          chains.add(chain);
        } catch (e) {
          console.warn('Master effects unavailable', e);
          input = real;
        }
        inputs.set(this, input);
      }
      return input;
    },
  });
  window.AudioContext = FxAudioContext;
}

function buildChain(ctx: AudioContext, out: AudioNode): { input: AudioNode; chain: Chain } {
  const input = ctx.createGain();

  // Take off rumble below the guitar and bass range, and a little of the fizzy top end.
  const lowCut = ctx.createBiquadFilter();
  lowCut.type = 'highpass';
  lowCut.frequency.value = 30;
  const shelf = ctx.createBiquadFilter();
  shelf.type = 'highshelf';
  shelf.frequency.value = 9000;
  shelf.gain.value = -2;
  input.connect(lowCut).connect(shelf);

  const dry = ctx.createGain();
  const send = ctx.createGain();
  const preDelay = ctx.createDelay(0.1);
  preDelay.delayTime.value = 0.018;
  const convolver = ctx.createConvolver();
  const [left, right] = impulseResponse(ctx.sampleRate, 2.2, 1.5);
  const ir = ctx.createBuffer(2, left.length, ctx.sampleRate);
  ir.copyToChannel(left as Float32Array<ArrayBuffer>, 0);
  ir.copyToChannel(right as Float32Array<ArrayBuffer>, 1);
  convolver.buffer = ir;

  // Gentle bus compression to glue the tracks, then a limiter against clipping.
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 10;
  comp.ratio.value = 2;
  comp.attack.value = 0.01;
  comp.release.value = 0.25;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.1;

  shelf.connect(dry).connect(comp);
  shelf.connect(send).connect(preDelay).connect(convolver).connect(comp);
  comp.connect(limiter).connect(out);

  const chain = { dry, send };
  applyReverb(chain);
  return { input, chain };
}

/** Small deterministic PRNG (mulberry32). */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A synthetic room impulse response: a few early reflections, then decaying noise that gets
 * darker over time (as real rooms absorb high frequencies faster). Left and right use different
 * noise, which gives the reverb its width.
 * @param seconds length of the response
 * @param rt60 time in seconds for the tail to fall by 60 dB
 */
export function impulseResponse(sampleRate: number, seconds: number, rt60: number, seed = 1): [Float32Array, Float32Array] {
  const n = Math.max(1, Math.floor(sampleRate * seconds));
  const channels: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
  const fadeIn = Math.floor(sampleRate * 0.004);
  channels.forEach((data, ch) => {
    const rnd = prng(seed * 7919 + ch * 104729);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const env = Math.exp((-6.9078 * t) / rt60); // -60 dB at rt60
      // Low-pass coefficient falls from bright to dark over the tail.
      const k = 0.85 * Math.exp(-t / (rt60 * 0.45)) + 0.08;
      lp += k * (rnd() * 2 - 1 - lp);
      const ramp = i < fadeIn ? i / fadeIn : 1;
      data[i] = lp * env * ramp;
    }
    // Early reflections from nearby walls.
    for (let r = 0; r < 6; r++) {
      const at = Math.floor(sampleRate * (0.007 + rnd() * 0.05));
      if (at < n) data[at] += (rnd() < 0.5 ? -1 : 1) * (0.5 - r * 0.06);
    }
  });
  return channels;
}
