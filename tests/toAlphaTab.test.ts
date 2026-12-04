import { describe, expect, it } from 'vitest';
import { Settings, midi } from '@coderline/alphatab';
import { toAlphaTab } from '../src/renderer/src/engine/toAlphaTab';
import { newSong } from '../src/renderer/src/model/factory';
import type { Song } from '../src/renderer/src/model/types';

function sampleSong(): Song {
  const song = newSong(
    [
      { kind: 'guitar', strings: 7, tuning: [64, 59, 55, 50, 45, 40, 33], tuningName: 'Drop A (7)' },
      { kind: 'bass', strings: 5 },
      { kind: 'drums' },
    ],
    2,
  );
  song.masterBars[0].section = 'Intro';
  song.masterBars[1].repeatEnd = 2;
  song.masterBars[0].repeatStart = true;
  // 7-string: open low A, then fret 3 on the low string, and a chord.
  song.tracks[0].bars[0].voices[0].beats = [
    { duration: 4, notes: [{ string: 6, fret: 0, palmMute: true }] },
    { duration: 4, notes: [{ string: 6, fret: 3, hammer: true }] },
    { duration: 4, notes: [{ string: 6, fret: 5 }] },
    { duration: 4, notes: [{ string: 0, fret: 12, vibrato: 'wide' }, { string: 1, fret: 13 }] },
  ];
  song.tracks[1].bars[0].voices[0].beats = [{ duration: 1, notes: [{ string: 4, fret: 0 }] }];
  song.tracks[2].bars[0].voices[0].beats = [
    { duration: 4, notes: [{ string: 13, fret: 0 }, { string: 6, fret: 0 }] },
    { duration: 4, notes: [{ string: 11, fret: 0 }] },
    { duration: 2, notes: [] },
  ];
  return song;
}

describe('toAlphaTab', () => {
  it('builds a score with correct pitches, strings and structure', () => {
    const song = sampleSong();
    const { score, beatsOf, refOf } = toAlphaTab(song, new Settings());
    expect(score.tracks.length).toBe(3);
    expect(score.masterBars.length).toBe(2);
    expect(score.masterBars[0].isRepeatStart).toBe(true);
    expect(score.masterBars[1].repeatCount).toBe(2);
    expect(score.masterBars[0].section?.text).toBe('Intro');

    const g = beatsOf[0][0][0];
    expect(g.length).toBe(4);
    // Low A1 = MIDI 33 on the 7th string.
    expect(g[0].notes[0].realValue).toBe(33);
    expect(g[1].notes[0].realValue).toBe(36);
    expect(g[0].notes[0].isPalmMute).toBe(true);
    expect(g[3].notes.map((n) => n.realValue).sort()).toEqual([72, 76]);
    expect(refOf.get(g[2])).toEqual({ track: 0, bar: 0, voice: 0, beat: 2 });

    // 5-string bass low B0 = 23.
    expect(beatsOf[1][0][0][0].notes[0].realValue).toBe(23);
    // Empty bar gets a placeholder beat.
    const empty = beatsOf[1][1][0][0];
    expect(empty.isEmpty).toBe(true);
    expect(refOf.get(empty)?.beat).toBe(-1);

    // Drums: kick + hi-hat.
    const kit = beatsOf[2][0][0][0];
    expect(kit.notes.map((n) => n.percussionArticulation).sort()).toEqual([36, 42]);
    expect(beatsOf[2][0][0][2].isRest).toBe(true);
  });

  it('generates MIDI that alphaTab accepts', () => {
    const { score } = toAlphaTab(sampleSong(), new Settings());
    const file = new midi.MidiFile();
    const handler = new midi.AlphaSynthMidiFileHandler(file, true);
    const gen = new midi.MidiFileGenerator(score, new Settings(), handler);
    gen.generate();
    const bytes = file.toBinary();
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
    expect(bytes.length).toBeGreaterThan(100);
  });
});
