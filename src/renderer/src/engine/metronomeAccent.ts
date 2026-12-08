import { midi } from '@coderline/alphatab';

/**
 * Accents the first beat of each bar. alphaTab's metronome plays the same click on every beat,
 * and its synthesizer runs in a worker; but the MIDI it plays is made here. The metronome has a
 * channel of its own, the first above all the song's channels, so the MIDI can shape that
 * channel: the first beat's click at full volume and a whole tone higher, the others softer.
 *
 * Only volume and pitch-wheel messages are added: a note on the metronome's channel would make
 * alphaTab move the metronome to the next channel up.
 */

/** Channel volume (MIDI 0–127) of the clicks on the other beats: about 5 dB softer than the first. */
export const SOFT = 105;
const LOUD = 127;
/** Pitch wheel of the first beat's click: the top of the range, two semitones up. */
export const HIGH = 16383;
const CENTRE = 8192;

/** The channel alphaTab's synthesizer gives the metronome: one above the highest the song uses. */
export function metronomeChannel(file: midi.MidiFile): number {
  let max = 0;
  for (const t of file.tracks)
    for (const e of t.events)
      if (e.type === midi.MidiEventType.ProgramChange || e.type === midi.MidiEventType.NoteOn)
        max = Math.max(max, (e as midi.ProgramChangeEvent | midi.NoteOnEvent).channel);
  return max + 1;
}

interface MetronomeClick {
  tick: number;
  metronomeNumerator: number;
  metronomeDurationInTicks: number;
}

/** Adds the accents; returns the number of first beats accented. */
export function accentMetronome(file: midi.MidiFile): number {
  const firsts: MetronomeClick[] = [];
  for (const t of file.tracks)
    for (const e of t.events)
      if (e.type === midi.MidiEventType.AlphaTabMetronome && (e as unknown as MetronomeClick).metronomeNumerator === 0)
        firsts.push(e as unknown as MetronomeClick);
  if (!firsts.length || !file.tracks.length) return 0;

  const channel = metronomeChannel(file);
  const volume = (tick: number, v: number) => new midi.ControlChangeEvent(0, tick, channel, midi.ControllerType.VolumeCoarse, v);
  const pitch = (tick: number, v: number) => new midi.PitchBendEvent(0, tick, channel, v);
  // Each added event goes before the song's events at its tick, so a click hears it.
  const added = new Set<midi.MidiEvent>([volume(0, SOFT), pitch(0, CENTRE)]);
  for (const c of firsts) {
    added.add(volume(c.tick, LOUD));
    added.add(pitch(c.tick, HIGH));
    // Back halfway to the next beat, after the click has sounded.
    const back = c.tick + Math.max(1, Math.floor(c.metronomeDurationInTicks / 2));
    added.add(volume(back, SOFT));
    added.add(pitch(back, CENTRE));
  }
  const events = file.tracks[0].events;
  events.push(...added);
  // Stable: at the same tick, added events first, the others in their order.
  events.sort((a, b) => a.tick - b.tick || Number(added.has(b)) - Number(added.has(a)));
  return firsts.length;
}
