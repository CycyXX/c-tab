/**
 * Master bus for the synthesizer: a little tone shaping, gentle compression and a limiter.
 * (Reverb and delay are per track and run in the synthesizer worker: see fx/.)
 *
 * alphaTab creates its own AudioContext and connects its output straight to
 * `context.destination`, with no way to insert effects. installMasterFx() replaces
 * window.AudioContext with a subclass whose `destination` is the input of this chain,
 * which then feeds the real destination. It must run before the AlphaTabApi is created.
 * The reference recording plays through an <audio> element and is not affected.
 */

let installed = false;

export function installMasterFx() {
  if (installed || typeof window === 'undefined' || !('AudioContext' in window)) return;
  installed = true;
  const Native = window.AudioContext;
  const nativeDestination = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination')?.get;
  if (!nativeDestination) return;
  const inputs = new WeakMap<AudioContext, AudioNode>();

  class FxAudioContext extends Native {}
  Object.defineProperty(FxAudioContext.prototype, 'destination', {
    configurable: true,
    get(this: AudioContext) {
      const real = nativeDestination.call(this) as AudioDestinationNode;
      let input = inputs.get(this);
      if (!input) {
        try {
          input = buildChain(this, real);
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

function buildChain(ctx: AudioContext, out: AudioNode): AudioNode {
  const input = ctx.createGain();

  // Take off rumble below the guitar and bass range, and a little of the fizzy top end.
  const lowCut = ctx.createBiquadFilter();
  lowCut.type = 'highpass';
  lowCut.frequency.value = 30;
  const shelf = ctx.createBiquadFilter();
  shelf.type = 'highshelf';
  shelf.frequency.value = 9000;
  shelf.gain.value = -2;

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

  input.connect(lowCut).connect(shelf).connect(comp).connect(limiter).connect(out);
  return input;
}
