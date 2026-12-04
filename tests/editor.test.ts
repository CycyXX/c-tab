import { beforeEach, describe, expect, it } from 'vitest';
import { Settings, exporter, midi } from '@coderline/alphatab';
import * as cmd from '../src/renderer/src/editor/commands';
import * as clip from '../src/renderer/src/editor/clipboard';
import { getState, loadDocument, redo, setState, undo } from '../src/renderer/src/editor/store';
import { newSong } from '../src/renderer/src/model/factory';
import { barTicks, voiceTicks, ticksToDurations } from '../src/renderer/src/model/durations';
import { parsePitch, pitchName, placePitches } from '../src/renderer/src/model/pitch';
import { parseSong, serializeSong } from '../src/renderer/src/io/ctabFile';
import { exportMidi } from '../src/renderer/src/io/midiExport';
import { toAlphaTab } from '../src/renderer/src/engine/toAlphaTab';
import { fromAlphaTab, importScoreBytes } from '../src/renderer/src/engine/fromAlphaTab';

const beats = (t = 0, bar = 0) =>
  getState()
    .song.tracks[t].bars[bar].voices[0].beats.map((b) => `${b.duration}${b.dots ? '.' : ''}:${b.notes.map((n) => `${n.string}/${n.fret}${n.tie ? 't' : ''}`).join('+') || 'r'}`)
    .join(' ');

beforeEach(() => {
  loadDocument(
    newSong([
      { kind: 'guitar', strings: 7 },
      { kind: 'bass', strings: 5 },
    ]),
    null,
  );
  setState({ input: { duration: 4, dots: 0 } });
});

describe('pitch', () => {
  it('names and parses pitches', () => {
    expect(pitchName(40)).toBe('E2');
    expect(pitchName(35)).toBe('B1');
    expect(parsePitch('F#1')).toBe(30);
    expect(parsePitch('Bb3')).toBe(58);
    expect(parsePitch('x')).toBeNull();
  });
  it('places pitches on distinct strings', () => {
    const p = placePitches([64, 59, 55, 50, 45, 40], [40, 47, 52]);
    expect(new Set(p.map((x) => x!.string)).size).toBe(3);
  });
});

describe('durations', () => {
  it('splits ticks into dotted/plain durations', () => {
    expect(ticksToDurations(960 * 3)).toEqual([{ duration: 2, dots: 1 }]);
    expect(ticksToDurations(960 + 480)).toEqual([{ duration: 4, dots: 1 }]);
  });
});

describe('note entry', () => {
  it('enters notes in the append slot and fills bars', () => {
    cmd.setCursor({ string: 6 });
    for (const f of [0, 3, 5, 7]) {
      cmd.setFret(f);
      cmd.moveBeat(1);
    }
    expect(beats()).toBe('4:6/0 4:6/3 4:6/5 4:6/7');
    // The bar is full, so the cursor moved to bar 2.
    expect(getState().cursor.bar).toBe(1);
  });

  it('S makes a legato slide first: the target note is not picked again', () => {
    cmd.setCursor({ string: 6 });
    cmd.setFret(3);
    cmd.cycleSlide();
    cmd.moveBeat(1);
    cmd.setFret(5);
    expect(getState().song.tracks[0].bars[0].voices[0].beats[0].notes[0].slideOut).toBe('legato');
    const noteOns = () => {
      const { score } = toAlphaTab(getState().song, new Settings());
      const file = new midi.MidiFile();
      new midi.MidiFileGenerator(score, new Settings(), new midi.AlphaSynthMidiFileHandler(file)).generate();
      return file.events.filter((e) => e.type === midi.MidiEventType.NoteOn && e.track === 0).length;
    };
    expect(noteOns()).toBe(1);
    // A second S makes it a shift slide, which picks the target note again.
    cmd.moveBeat(-1);
    cmd.cycleSlide();
    expect(getState().song.tracks[0].bars[0].voices[0].beats[0].notes[0].slideOut).toBe('shift');
    expect(noteOns()).toBe(2);
  });

  it('two digits typed quickly make one fret', () => {
    cmd.typeDigit(1);
    cmd.typeDigit(2);
    expect(beats()).toBe('4:0/12');
    expect(getState().undoStack.length).toBe(1);
  });

  it('pushes overflow into the next bar with a tie', () => {
    cmd.setCursor({ string: 0 });
    cmd.setDuration(2);
    cmd.setFret(1);
    cmd.moveBeat(1);
    cmd.toggleDot();
    cmd.setFret(2); // dotted half after a half: one quarter spills into bar 2
    expect(beats(0, 0)).toBe('2:0/1 2:0/2');
    expect(beats(0, 1)).toBe('4:0/2t');
    expect(voiceTicks(getState().song.tracks[0].bars[0].voices[0])).toBe(barTicks(getState().song.masterBars[0]));
  });

  it('undo and redo restore song and cursor', () => {
    cmd.setFret(5);
    cmd.toggleNoteFlag('palmMute');
    undo();
    expect(getState().song.tracks[0].bars[0].voices[0].beats[0].notes[0].palmMute).toBeUndefined();
    redo();
    expect(getState().song.tracks[0].bars[0].voices[0].beats[0].notes[0].palmMute).toBe(true);
  });

  it('moves a note to another string keeping the pitch', () => {
    cmd.setCursor({ string: 1 });
    cmd.setFret(5); // B3 + 5 = E4
    cmd.moveNoteString(-1);
    expect(beats()).toBe('4:0/0');
  });
});

describe('tuning', () => {
  it('re-frets notes when retuning with keep-pitches', () => {
    cmd.setCursor({ string: 6 });
    cmd.setFret(2); // B1 + 2 = C#2 (37)
    cmd.retuneTrack(0, [64, 59, 55, 50, 45, 40, 33], 'Drop A (7)', true);
    expect(beats()).toBe('4:6/4');
  });
  it('keeps frets when asked', () => {
    cmd.setCursor({ string: 6 });
    cmd.setFret(2);
    cmd.retuneTrack(0, [64, 59, 55, 50, 45, 40, 33], 'Drop A (7)', false);
    expect(beats()).toBe('4:6/2');
  });
});

describe('clipboard', () => {
  it('copies beats from a 7-string to a 5-string bass an octave lower', () => {
    cmd.setCursor({ string: 6 });
    cmd.setFret(0); // B1
    cmd.moveBeat(1);
    cmd.setFret(5); // E2
    setState({ anchor: { ...getState().cursor, beat: 0 } });
    expect(clip.copy()).toBe(true);
    cmd.setCursor({ track: 1, bar: 0, beat: 0, string: 0 });
    clip.paste(false);
    // B0 and E1, kept on the lowest string like the guitar riff.
    expect(beats(1)).toBe('4:4/0 4:4/5');
  });

  it('duplicates the current bar', () => {
    cmd.setFret(3);
    clip.duplicate();
    expect(getState().song.masterBars.length).toBe(5);
    expect(beats(0, 1)).toBe('4:0/3');
  });
});

describe('bars', () => {
  it('carries a time signature change forward', () => {
    cmd.setCursor({ bar: 1 });
    cmd.updateMasterBars('ts', { num: 7, den: 8 });
    const mbs = getState().song.masterBars;
    expect([mbs[0].num, mbs[1].num, mbs[2].num, mbs[3].num]).toEqual([4, 7, 7, 7]);
  });
  it('toggles a line break on the cursor bar and passes it to alphaTab', () => {
    cmd.toggleLineBreak(); // bar 1: always starts a line, nothing to do
    expect(getState().song.masterBars[0].lineBreak).toBeUndefined();
    cmd.setCursor({ bar: 2 });
    cmd.toggleLineBreak();
    expect(getState().song.masterBars[2].lineBreak).toBe(true);
    const { score } = toAlphaTab(getState().song, new Settings());
    expect([...(score.tracks[1].lineBreaks ?? [])]).toEqual([2]);
    // Duplicating the bar does not repeat the break.
    clip.duplicate();
    expect(getState().song.masterBars[3].lineBreak).toBeUndefined();
    cmd.setCursor({ bar: 2 });
    cmd.toggleLineBreak();
    expect(getState().song.masterBars[2].lineBreak).toBeUndefined();
  });
  it('pastes line breaks inside the copied bars, not on the first one', () => {
    cmd.updateMasterBars('lb', { lineBreak: true }, 1, 1);
    cmd.updateMasterBars('lb', { lineBreak: true }, 2, 2);
    cmd.setCursor({ track: 0, bar: 1 });
    setState({ anchor: { ...getState().cursor, track: 1, bar: 2 } }); // bars 2–3, both tracks
    expect(clip.copy()).toBe(true);
    cmd.setCursor({ track: 0, bar: 3, beat: 0 });
    setState({ anchor: null });
    clip.paste(true);
    const lb = getState().song.masterBars.map((m) => !!m.lineBreak);
    expect(lb.slice(3, 5)).toEqual([false, true]);
  });
  it('inserts and deletes bars in all tracks', () => {
    cmd.insertBarBefore();
    expect(getState().song.masterBars.length).toBe(5);
    expect(getState().song.tracks[1].bars.length).toBe(5);
    cmd.deleteBars();
    expect(getState().song.tracks[1].bars.length).toBe(4);
  });
});

describe('files', () => {
  it('round-trips a .ctab file', () => {
    cmd.setFret(7);
    cmd.toggleVibrato();
    const text = serializeSong(getState().song);
    expect(parseSong(text)).toEqual(getState().song);
  });

  it('repairs a damaged file', () => {
    const s = JSON.parse(serializeSong(getState().song));
    s.tracks[0].bars.length = 1;
    const fixed = parseSong(JSON.stringify(s));
    expect(fixed.tracks[0].bars.length).toBe(fixed.masterBars.length);
  });

  it('exports MIDI', () => {
    cmd.setFret(7);
    const bytes = exportMidi(getState().song);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
  });

  it('round-trips through Guitar Pro 7 format', () => {
    cmd.setCursor({ string: 6 });
    for (const f of [0, 3, 5]) {
      cmd.setFret(f);
      cmd.toggleNoteFlag('palmMute');
      cmd.moveBeat(1);
    }
    cmd.setCursor({ string: 0 });
    cmd.setFret(12);
    cmd.toggleVibrato();
    cmd.updateMasterBars('s', { section: 'Verse' }, 0, 0);
    const settings = new Settings();
    const { score } = toAlphaTab(getState().song, settings);
    const gp = new exporter.Gp7Exporter().export(score, settings);
    const back = importScoreBytes(gp, settings);
    expect(back.tracks.length).toBe(2);
    expect(back.tracks[0].tuning).toEqual(getState().song.tracks[0].tuning);
    expect(back.tracks[1].kind).toBe('bass');
    expect(back.masterBars[0].section).toBe('Verse');
    const b = back.tracks[0].bars[0].voices[0].beats;
    expect(b.map((x) => x.notes.map((n) => `${n.string}/${n.fret}`).join())).toEqual(['6/0', '6/3', '6/5', '0/12']);
    expect(b[0].notes[0].palmMute).toBe(true);
    expect(b[3].notes[0].vibrato).toBe('slight');
    // And the converted model renders again.
    expect(() => toAlphaTab(fromAlphaTab(toAlphaTab(back, settings).score), settings)).not.toThrow();
  });
});
