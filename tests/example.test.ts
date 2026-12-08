import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Settings, midi } from '@coderline/alphatab';
import { parseSong } from '../src/renderer/src/io/ctabFile';
import { toAlphaTab } from '../src/renderer/src/engine/toAlphaTab';
import { exportGuitarPro } from '../src/renderer/src/io/gpExport';
import { exportMidi } from '../src/renderer/src/io/midiExport';
import { asciiTab } from '../src/renderer/src/io/asciiTab';
import { importScoreBytes } from '../src/renderer/src/engine/fromAlphaTab';
import { voiceFill } from '../src/renderer/src/model/durations';
import type { Song } from '../src/renderer/src/model/types';

/** The example song in examples/ must keep opening, playing and exporting. */
describe('example song', () => {
  const song = parseSong(readFileSync('examples/Night Drive.ctab', 'utf8'));

  it('opens with every bar of every track full', () => {
    expect(song.tracks.map((t) => t.name)).toEqual(['Lead Guitar', 'Rhythm Guitar', 'Bass', 'Drums']);
    for (const t of song.tracks)
      t.bars.forEach((b, i) => expect(`${t.name} bar ${i + 1}: ${voiceFill(b.voices[0], song.masterBars[i])}`).toBe(`${t.name} bar ${i + 1}: full`));
    expect(song.masterBars.map((m) => m.section).filter(Boolean)).toEqual(['Intro', 'Verse', 'Chorus', 'Solo', 'Outro']);
  });

  it('plays the verse twice and slows down at the end', () => {
    const { score } = toAlphaTab(song, new Settings());
    const file = new midi.MidiFile();
    new midi.MidiFileGenerator(score, new Settings(), new midi.AlphaSynthMidiFileHandler(file)).generate();
    const tempos = file.events.filter((e) => e.type === midi.MidiEventType.TempoChange).length;
    expect(tempos).toBeGreaterThan(2);
    expect(exportMidi(song).length).toBeGreaterThan(1000);
  });

  it('exports to Guitar Pro and back with the same drums, structure and chords', () => {
    const back = importScoreBytes(exportGuitarPro(song), new Settings());
    const drumIds = (s: Song) => s.tracks[3].bars.flatMap((b) => b.voices[0].beats.map((x) => x.notes.map((n) => s.tracks[3].tuning[n.string]).join('+')));
    expect(drumIds(back)).toEqual(drumIds(song));
    const structure = (s: Song) => s.masterBars.map((m) => [m.repeatStart, m.repeatEnd, m.endings, m.tempo, m.tempoRamp, m.section]);
    expect(structure(back)).toEqual(structure(song));
    expect(back.tracks[1].chords).toEqual(song.tracks[1].chords);
  });

  it('writes a text tab with the chords and lyrics', () => {
    const text = asciiTab(song);
    expect(text).toContain('Chords: Em 022000');
    expect(text).toContain('Head-');
  });
});
