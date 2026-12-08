import { midi, model } from '@coderline/alphatab';

/**
 * How a slide into a note sounds. alphaTab starts it on the beat and makes it last a quarter
 * of the note, so a long note slides for a long time. Here it is played like a grace note: the
 * note starts a moment before the beat, below (or above) its pitch, and arrives on the beat.
 */

/** Length of the slide: short, like a grace note, and never longer than a 16th note. */
export const SLIDE_IN_MS = 90;
const SIXTEENTH = 240;
/** How far below or above the note the slide starts, in quarter tones (alphaTab's bend unit): 2 semitones. */
const SLIDE_IN_DISTANCE = 4;

/** The slide's length in MIDI ticks (960 per quarter note) at a tempo. */
export function slideInTicks(bpm: number): number {
  return Math.min(SIXTEENTH, Math.round((SLIDE_IN_MS * bpm * 960) / 60000));
}

type Fn = (...args: never[]) => unknown;
type Generator = {
  _generateNote?: Fn;
  _generateSlide?: Fn;
  _generateBendValues?: Fn;
  /** Ticks the note being generated was moved forward by (0 if none). */
  __slideInLead?: number;
};
type GeneratorThis = Generator & {
  _handler: { addNoteBend(track: number, tick: number, channel: number, key: number, value: number): void };
};

/** Whether the slide-in is played the grace-note way: bends, whammy and ties keep alphaTab's playback. */
const graceSlide = (n: model.Note) =>
  n.slideInType !== model.SlideInType.None && !n.hasBend && !n.beat.hasWhammyBar && !n.isTieDestination && n.beat.graceType === model.GraceType.None;

const generator = midi.MidiFileGenerator.prototype as unknown as Generator;
const generateNote = generator._generateNote as
  | ((this: GeneratorThis, note: model.Note, start: number, duration: number, tempo: number, ...rest: unknown[]) => void)
  | undefined;
const generateSlide = generator._generateSlide as
  | ((this: GeneratorThis, note: model.Note, start: number, duration: unknown, key: number, channel: number, tempo: number) => void)
  | undefined;
const getPitchWheel = (midi.MidiFileGenerator as unknown as { getPitchWheel?: (v: number) => number }).getPitchWheel;

if (generateNote && generateSlide && generator._generateBendValues && getPitchWheel) {
  // The note starts before its beat (not before the start of the song), and lasts that much longer.
  generator._generateNote = function (this: GeneratorThis, note: model.Note, start: number, duration: number, tempo: number, ...rest: unknown[]) {
    if (!graceSlide(note)) return generateNote.call(this, note, start, duration, tempo, ...rest);
    const lead = Math.min(start, slideInTicks(tempo));
    this.__slideInLead = lead;
    try {
      generateNote.call(this, note, start - lead, duration + lead, tempo, ...rest);
    } finally {
      this.__slideInLead = 0;
    }
  } as Fn;

  // The pitch glides to the note's own in that time, reaching it on the beat. A slide out of
  // the same note is left to alphaTab.
  generator._generateSlide = function (this: GeneratorThis, note: model.Note, start: number, duration: unknown, key: number, channel: number, tempo: number) {
    if (!graceSlide(note)) return generateSlide.call(this, note, start, duration, key, channel, tempo);
    // At the very start of the song the note cannot start earlier: it slides on the beat.
    const ticks = this.__slideInLead || slideInTicks(tempo);
    const from = getPitchWheel(note.slideInType === model.SlideInType.IntoFromBelow ? -SLIDE_IN_DISTANCE : SLIDE_IN_DISTANCE);
    const track = note.beat.voice.bar.staff.track.index;
    const bendValues = generator._generateBendValues as unknown as (
      this: GeneratorThis,
      tick: number,
      ticks: number,
      from: number,
      to: number,
      tempo: number,
      add: (tick: number, value: number) => void,
    ) => void;
    const add = (tick: number, value: number) => this._handler.addNoteBend(track, tick, channel, key, value);
    bendValues.call(this, start, ticks, from, getPitchWheel(0), tempo, add);
    add(start + ticks, getPitchWheel(0));
    if (note.slideOutType !== model.SlideOutType.None) {
      const type = note.slideInType;
      note.slideInType = model.SlideInType.None;
      try {
        generateSlide.call(this, note, start, duration, key, channel, tempo);
      } finally {
        note.slideInType = type;
      }
    }
  } as Fn;
} else {
  console.warn('alphaTab changed: a slide into a note plays the old way');
}
