import { beforeEach, describe, expect, it } from 'vitest';
import { Settings, midi } from '@coderline/alphatab';
import * as cmd from '../src/renderer/src/editor/commands';
import { getState, loadDocument, setState, undo } from '../src/renderer/src/editor/store';
import { newSong } from '../src/renderer/src/model/factory';
import { parseSong, serializeSong } from '../src/renderer/src/io/ctabFile';
import { exportGuitarPro } from '../src/renderer/src/io/gpExport';
import { exportMidi } from '../src/renderer/src/io/midiExport';
import { asciiTab } from '../src/renderer/src/io/asciiTab';
import { toAlphaTab } from '../src/renderer/src/engine/toAlphaTab';
import { importScoreBytes } from '../src/renderer/src/engine/fromAlphaTab';
import { playedSpan } from '../src/renderer/src/engine/swing';
import { swingWarp } from '../src/renderer/src/model/swing';
import type { Beat, MasterBar, Song } from '../src/renderer/src/model/types';

const n = (fret = 0, extra: object = {}) => ({ string: 0, fret, ...extra });

/** Note-on tick and length of every note of the first track, as alphaTab generates them. */
function played(song: Song) {
  const settings = new Settings();
  const { score } = toAlphaTab(song, settings);
  const file = new midi.MidiFile();
  new midi.MidiFileGenerator(score, settings, new midi.AlphaSynthMidiFileHandler(file)).generate();
  const ons: midi.NoteOnEvent[] = [];
  const offs: midi.NoteOffEvent[] = [];
  for (const t of file.tracks)
    for (const e of t.events) {
      if (e instanceof midi.NoteOnEvent && e.track === 0) ons.push(e);
      else if (e instanceof midi.NoteOffEvent && e.track === 0) offs.push(e);
    }
  const shift = file.tickShift;
  return ons
    .map((on) => {
      const off = offs.find((o) => o.noteKey === on.noteKey && o.tick > on.tick);
      return [on.tick - shift, (off?.tick ?? on.tick) - on.tick] as [number, number];
    })
    .sort((a, b) => a[0] - b[0]);
}

function songWith(beats: Beat[], feel?: MasterBar['tripletFeel'], bars = 1): Song {
  const song = newSong([{ kind: 'guitar', strings: 6 }], bars);
  song.tracks[0].bars[0].voices[0].beats = beats;
  if (feel) song.masterBars[0].tripletFeel = feel;
  return song;
}

const pair: Beat[] = [
  { duration: 8, notes: [n(1)] },
  { duration: 8, notes: [n(2)] },
  { duration: 4, notes: [n(3)] },
  { duration: 2, notes: [n(4)] },
];

describe('swing playback', () => {
  it('warps a pair of notes', () => {
    const triplet = { unit: 480, ratio: 2 / 3 };
    expect([0, 480, 960].map((q) => swingWarp(q, 960, triplet))).toEqual([0, 640, 960]);
    expect(swingWarp(480, 960, { unit: 480, ratio: 3 / 4 })).toBe(720);
    // A lone note at the end of an odd bar stays where it is.
    expect(swingWarp(480, 480, triplet)).toBe(480);
  });

  it('plays straight eighths straight', () => {
    expect(played(songWith(pair)).map((x) => x[0])).toEqual([0, 480, 960, 1920]);
  });

  it('plays the second eighth of a pair as the last third of the beat', () => {
    const p = played(songWith(pair, '8th'));
    expect(p.map((x) => x[0])).toEqual([0, 640, 960, 1920]);
    expect(p[0][1]).toBeGreaterThan(550); // the first note is stretched to the third triplet
    expect(p[1][1]).toBeLessThan(400);
  });

  it('plays hard swing 3:1', () => {
    expect(played(songWith(pair, 'dotted8th')).map((x) => x[0])).toEqual([0, 720, 960, 1920]);
  });

  it('swings syncopations: eighth, quarter, eighth', () => {
    const song = songWith(
      [
        { duration: 8, notes: [n(1)] },
        { duration: 4, notes: [n(2)] },
        { duration: 8, notes: [n(3)] },
        { duration: 2, notes: [n(4)] },
      ],
      '8th',
    );
    const p = played(song);
    expect(p.map((x) => x[0])).toEqual([0, 640, 1600, 1920]);
    // The quarter note runs from the third triplet to the third triplet of the next beat.
    expect(p[1][1]).toBeGreaterThan(900);
  });

  it('swings an off-beat eighth that is tied over the beat', () => {
    const song = songWith(
      [
        { duration: 8, notes: [n(1)] },
        { duration: 8, notes: [n(2)] },
        { duration: 8, notes: [n(2, { tie: true })] },
        { duration: 8, notes: [n(3)] },
        { duration: 2, notes: [n(4)] },
      ],
      '8th',
    );
    const p = played(song);
    expect(p[1][0]).toBe(640);
    // 640 up to the swung start of the second note after it: 960 + 640.
    expect(p[1][1]).toBeGreaterThan(900);
    expect(p.length).toBe(4);
  });

  it('keeps triplets as written', () => {
    const song = songWith(
      [
        { duration: 8, tuplet: [3, 2], notes: [n(1)] },
        { duration: 8, tuplet: [3, 2], notes: [n(2)] },
        { duration: 8, tuplet: [3, 2], notes: [n(3)] },
        { duration: 4, notes: [n(4)] },
        { duration: 2, notes: [n(5)] },
      ],
      '8th',
    );
    expect(played(song).map((x) => x[0])).toEqual([0, 320, 640, 960, 1920]);
  });

  it('swings sixteenths', () => {
    const song = songWith(
      [
        { duration: 16, notes: [n(1)] },
        { duration: 16, notes: [n(2)] },
        { duration: 8, notes: [n(3)] },
        { duration: 4, notes: [n(4)] },
        { duration: 2, notes: [n(5)] },
      ],
      '16th',
    );
    expect(played(song).map((x) => x[0])).toEqual([0, 320, 480, 960, 1920]);
  });

  it('only swings the bars that have a feel, and leaves the score as it was', () => {
    const song = songWith(pair, undefined, 2);
    song.tracks[0].bars[1].voices[0].beats = pair.map((b) => ({ ...b }));
    song.masterBars[1].tripletFeel = '8th';
    const p = played(song);
    expect(p.map((x) => x[0])).toEqual([0, 480, 960, 1920, 3840, 4480, 4800, 5760]);

    const settings = new Settings();
    const { score } = toAlphaTab(song, settings);
    const beat = score.tracks[0].staves[0].bars[1].voices[0].beats[1];
    const start = beat.playbackStart;
    new midi.MidiFileGenerator(score, settings, new midi.AlphaSynthMidiFileHandler(new midi.MidiFile())).generate();
    expect(beat.playbackStart).toBe(start);
    expect(settings.player.playTripletFeel).toBe(true);
    expect(playedSpan(beat).start).toBe(640);
  });

  it('is part of the MIDI export', () => {
    const swung = exportMidi(songWith(pair, '8th'));
    const straight = exportMidi(songWith(pair));
    expect(Buffer.from(swung).equals(Buffer.from(straight))).toBe(false);
  });
});

describe('swing editing and files', () => {
  beforeEach(() => {
    loadDocument(newSong([{ kind: 'guitar', strings: 6 }], 6), null);
    setState({ input: { duration: 4, dots: 0 } });
  });
  const feels = () => getState().song.masterBars.map((m) => m.tripletFeel ?? '-').join(' ');

  it('carries on until the next change', () => {
    cmd.updateMasterBars('swing', { tripletFeel: 'dotted8th' }, 4, 4);
    expect(feels()).toBe('- - - - dotted8th dotted8th');
    cmd.updateMasterBars('swing', { tripletFeel: '8th' }, 1, 2);
    expect(feels()).toBe('- 8th 8th 8th dotted8th dotted8th');
  });

  it('Alt+S turns swing on and off from the cursor bar', () => {
    setState({ cursor: { ...getState().cursor, bar: 2 } });
    cmd.toggleSwing();
    expect(feels()).toBe('- - 8th 8th 8th 8th');
    cmd.toggleSwing();
    expect(feels()).toBe('- - - - - -');
    undo();
    expect(feels()).toBe('- - 8th 8th 8th 8th');
  });

  it('is set from the song properties and the bar properties', () => {
    cmd.updateMeta({}, undefined, '16th');
    expect(feels()).toBe('16th 16th 16th 16th 16th 16th');
    cmd.setBarProperties({ from: 3, to: 3, all: { tripletFeel: undefined }, first: {}, last: {} });
    expect(feels()).toBe('16th 16th 16th - - -');
  });

  it('survives .ctab, Guitar Pro and the text tab', () => {
    const song = songWith(pair, 'dotted8th', 2);
    song.masterBars[1].tripletFeel = 'dotted16th';
    expect(parseSong(serializeSong(song)).masterBars.map((m) => m.tripletFeel)).toEqual(['dotted8th', 'dotted16th']);
    const back = importScoreBytes(exportGuitarPro(song), new Settings());
    expect(back.masterBars.map((m) => m.tripletFeel)).toEqual(['dotted8th', 'dotted16th']);
    const text = asciiTab(song);
    expect(text).toContain('hard swing 8ths (dotted)');
    expect(text).toContain('(hard swing 16ths (dotted))');
  });
});
