import { midi, model } from '@coderline/alphatab';
import type { Beat } from '../model/types';

/** A beat whose notes all continue the previous beat's notes (a chord tied over). */
export const isTieContinuation = (beat: Pick<Beat, 'notes'>) => beat.notes.length > 0 && beat.notes.every((n) => n.tie);

/**
 * Length of a volume swell in MIDI ticks: the swelled beat and the beats tied on to it, also
 * over bar lines. A chord held into the next bar swells once, for as long as it rings.
 */
function swellTicks(beat: model.Beat, beatTicks: number): number {
  let ticks = beatTicks;
  for (let b = beat.nextBeat; b && b.notes.length > 0 && b.notes.every((n) => n.isTieDestination); b = b.nextBeat) ticks += b.playbackDuration;
  return ticks;
}

/**
 * alphaTab fades a swelled beat in over that beat alone. Let the fade run over the tied beats
 * as well (toAlphaTab leaves the swell off those, so it does not start over from silence).
 * Patches the MIDI generator once; it is used for playback and for the MIDI export alike.
 */
type FadeGenerator = { _generateFade?: (beat: model.Beat, start: number, ticks: number) => void };
const generator = midi.MidiFileGenerator.prototype as unknown as FadeGenerator;
const original = generator._generateFade;
if (typeof original === 'function') {
  generator._generateFade = function (this: unknown, beat, start, ticks) {
    original.call(this, beat, start, beat.fade === model.FadeType.FadeIn ? swellTicks(beat, ticks) : ticks);
  };
} else {
  console.warn('alphaTab changed: a volume swell only lasts one beat');
}
