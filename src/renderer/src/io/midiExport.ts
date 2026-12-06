import { midi, Settings } from '@coderline/alphatab';
import type { Song } from '../model/types';
import { toAlphaTab } from '../engine/toAlphaTab';

/** Standard MIDI File (format 1, one track per instrument) for use in a DAW. */
export function exportMidi(song: Song): Uint8Array {
  const settings = new Settings();
  const { score } = toAlphaTab(song, settings, { midiFile: true });
  const file = new midi.MidiFile();
  file.format = midi.MidiFileFormat.MultiTrack;
  const handler = new midi.AlphaSynthMidiFileHandler(file, true);
  const generator = new midi.MidiFileGenerator(score, settings, handler);
  generator.generate();
  return file.toBinary();
}
