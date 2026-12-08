import { beforeEach, describe, expect, it } from 'vitest';
import { Settings, exporter, midi } from '@coderline/alphatab';
import * as cmd from '../src/renderer/src/editor/commands';
import * as clip from '../src/renderer/src/editor/clipboard';
import { getState, isDirty, loadDocument, markSaved, redo, setState, undo } from '../src/renderer/src/editor/store';
import { bindingId, bindingsFor, eventToKeys, findBinding, setKeymapOverrides } from '../src/renderer/src/app/keymap';
import { paletteEntries, searchPalette } from '../src/renderer/src/app/palette';
import { newSong } from '../src/renderer/src/model/factory';
import { barTicks, longerWithin, voiceFill, voiceTicks, ticksToDurations } from '../src/renderer/src/model/durations';
import { parsePitch, pitchName, placePitches } from '../src/renderer/src/model/pitch';
import { parseSong, serializeSong, suggestedFileName } from '../src/renderer/src/io/ctabFile';
import { exportMidi } from '../src/renderer/src/io/midiExport';
import { exportGuitarPro } from '../src/renderer/src/io/gpExport';
import { asciiTab } from '../src/renderer/src/io/asciiTab';
import { chunksToText, lyricChunks, lyricsByBeat } from '../src/renderer/src/model/lyrics';
import { chordName, findVoicings, identifyChord, parseChordName, shapeText } from '../src/renderer/src/model/chords';
import { applyTaps, barTimeline, recordingAt, syncAnchors } from '../src/renderer/src/engine/referenceSync';
import { toAlphaTab } from '../src/renderer/src/engine/toAlphaTab';
import { fromAlphaTab, importScoreBytes } from '../src/renderer/src/engine/fromAlphaTab';
import type { Song } from '../src/renderer/src/model/types';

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

  it('shortens a new note that would run past the barline to the longest that fits', () => {
    cmd.setCursor({ string: 0 });
    cmd.setDuration(2);
    cmd.setFret(1);
    cmd.moveBeat(1);
    cmd.toggleDot();
    cmd.setFret(2); // dotted half after a half: only a half fits
    expect(beats(0, 0)).toBe('2:0/1 2:0/2');
    expect(getState().song.tracks[0].bars[1].voices[0].beats.length).toBe(0);
    expect(voiceTicks(getState().song.tracks[0].bars[0].voices[0])).toBe(barTicks(getState().song.masterBars[0]));
    // The chosen length stays for the next notes.
    expect(getState().input).toMatchObject({ duration: 2, dots: 1 });
    // A dotted value when that fits best: a whole note after a quarter becomes a dotted half.
    cmd.setCursor({ bar: 1, beat: 0 });
    cmd.setDuration(4);
    cmd.toggleDot();
    cmd.setFret(3);
    cmd.moveBeat(1);
    cmd.setDuration(1);
    cmd.toggleRest();
    expect(beats(0, 1)).toBe('4:0/3 2.:r');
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

  const at = () => ({ bar: getState().cursor.bar, beat: getState().cursor.beat });

  it('puts the cursor at the end of the pasted beats', () => {
    // Three beats, two of them copied (all the beats of a bar would copy the bar).
    cmd.setFret(1);
    cmd.moveBeat(1);
    cmd.setFret(2);
    cmd.moveBeat(1);
    cmd.setFret(3);
    setState({ anchor: { ...getState().cursor, beat: 0 }, cursor: { ...getState().cursor, beat: 1 } });
    clip.copy();
    cmd.setCursor({ bar: 1, beat: 0 });
    setState({ anchor: null });
    clip.paste(false);
    // The bar is not full: the free place after the pasted beats.
    expect(at()).toEqual({ bar: 1, beat: 2 });
    clip.paste(false);
    expect(beats(0, 1)).toBe('4:0/1 4:0/2 4:0/1 4:0/2');
    // The bar is full now: the next bar.
    expect(at()).toEqual({ bar: 2, beat: 0 });
    // Pasted over the end of a bar, the second beat lands in the next bar.
    cmd.setCursor({ bar: 0, beat: 3 });
    clip.paste(true);
    expect(beats(0, 0)).toBe('4:0/1 4:0/2 4:0/3 4:0/1');
    expect(at()).toEqual({ bar: 1, beat: 1 });
    // Ctrl+D on a beat: after its copy.
    cmd.setCursor({ bar: 3, beat: 0 });
    cmd.setFret(5);
    cmd.moveBeat(1);
    cmd.setFret(6);
    cmd.setCursor({ bar: 3, beat: 0 });
    setState({ anchor: { ...getState().cursor } });
    clip.duplicate();
    expect(beats(0, 3)).toBe('4:0/5 4:0/5 4:0/6');
    expect(at()).toEqual({ bar: 3, beat: 2 });
  });

  it('pastes bars without their section markers, keeping those pasted over, and goes after them', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 4);
    song.masterBars[0].section = 'Chorus';
    song.masterBars[2].section = 'Bridge';
    loadDocument(song, null);
    cmd.setFret(3);
    setState({ anchor: { ...getState().cursor, beat: 0 }, cursor: { ...getState().cursor, beat: Number.MAX_SAFE_INTEGER } });
    clip.copy();
    setState({ anchor: null });
    cmd.setCursor({ bar: 2, beat: 0 });
    clip.paste(false);
    expect(getState().song.masterBars.map((m) => m.section)).toEqual(['Chorus', undefined, 'Bridge', undefined]);
    expect(at()).toEqual({ bar: 3, beat: 0 });
    clip.paste(true);
    expect(getState().song.masterBars.map((m) => m.section)).toEqual(['Chorus', undefined, 'Bridge', undefined, undefined]);
    expect(beats(0, 3)).toBe('4:0/3');
    expect(at()).toEqual({ bar: 4, beat: 0 });
    // At the end of the song: the last pasted beat.
    cmd.setCursor({ bar: 4, beat: 0 });
    clip.paste(false);
    expect(at()).toEqual({ bar: 4, beat: 0 });
    // Ctrl+D on a whole bar does not repeat its section either.
    cmd.setCursor({ bar: 0, beat: 0 });
    clip.duplicate();
    expect(getState().song.masterBars[1].section).toBeUndefined();
  });

  it('keeps the repeats, endings, jumps and tempo changes of the bars pasted over', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 5);
    Object.assign(song.masterBars[0], { tempo: 140, repeatStart: true, repeatEnd: 3, endings: [1], doubleBar: true });
    Object.assign(song.masterBars[2], { endings: [1], repeatEnd: 2, directions: ['fine'] });
    Object.assign(song.masterBars[3], { tempo: 80, tempoRamp: true, num: 3 });
    loadDocument(song, null);
    cmd.setFret(3);
    setState({ anchor: { ...getState().cursor, beat: 0 }, cursor: { ...getState().cursor, beat: Number.MAX_SAFE_INTEGER } });
    clip.copy();
    setState({ anchor: null });
    cmd.setCursor({ bar: 2, beat: 0 });
    clip.paste(false);
    clip.paste(false);
    const mbs = getState().song.masterBars;
    expect(mbs[2]).toEqual({ num: 4, den: 4, key: 0, endings: [1], repeatEnd: 2, directions: ['fine'] });
    // The time signature comes with the music; the tempo change stays.
    expect(mbs[3]).toEqual({ num: 4, den: 4, key: 0, tempo: 80, tempoRamp: true });
    expect(beats(0, 3)).toBe('4:0/3');
    // Inserted bars still bring them.
    cmd.setCursor({ bar: 4, beat: 0 });
    clip.paste(true);
    expect(getState().song.masterBars[4]).toMatchObject({ tempo: 140, repeatStart: true, repeatEnd: 3 });
  });
});

describe('longer notes', () => {
  it('grows a note up to the end of its bar, never into the next one', () => {
    cmd.setFret(1);
    cmd.moveBeat(1);
    cmd.setFret(2);
    cmd.setCursor({ bar: 0, beat: 0 });
    cmd.durationLonger();
    expect(beats(0, 0)).toBe('2:0/1 4:0/2');
    // A whole note would not fit with the quarter after it: the longest that does.
    cmd.durationLonger();
    expect(beats(0, 0)).toBe('2.:0/1 4:0/2');
    expect(getState().status).toBe('As long as fits in the bar');
    // The bar is full: nothing changes, and the next bar stays empty.
    cmd.durationLonger();
    expect(beats(0, 0)).toBe('2.:0/1 4:0/2');
    expect(getState().status).toBe('No room in the bar for a longer note');
    expect(beats(0, 1)).toBe('');
  });

  it('picks the next longer value that fits, keeping tuplets', () => {
    const q = 960;
    expect(longerWithin({ duration: 4 }, 2 * q)).toEqual({ duration: 2, dots: undefined });
    expect(longerWithin({ duration: 4, dots: 1 }, 3 * q)).toEqual({ duration: 2, dots: 1 });
    expect(longerWithin({ duration: 4, dots: 1 }, 2 * q)).toEqual({ duration: 2, dots: undefined });
    expect(longerWithin({ duration: 4 }, 1.5 * q)).toEqual({ duration: 4, dots: 1 });
    expect(longerWithin({ duration: 4 }, q)).toBeNull();
    expect(longerWithin({ duration: 8, tuplet: [3, 2] }, 2 * q)).toEqual({ duration: 4, dots: undefined });
  });
});

describe('rests over a selection', () => {
  it('R turns every selected bar into one bar-long rest', () => {
    cmd.updateMasterBars('ts', { num: 3, den: 4 }, 2, 2);
    for (const bar of [0, 2]) {
      cmd.setCursor({ bar, beat: 0, string: 1 });
      cmd.setFret(3);
      cmd.moveBeat(1);
      cmd.setFret(5);
    }
    // Bars 1–3 (bar 2 is empty), whole bars.
    cmd.setCursor({ bar: 0, beat: 0 });
    setState({ anchor: { ...getState().cursor }, cursor: { ...getState().cursor, bar: 2, beat: Number.MAX_SAFE_INTEGER } });
    // R asks first: four notes in two bars would be replaced.
    expect(cmd.notesUnderRests()).toEqual({ notes: 4, bars: 2 });
    cmd.toggleRest();
    expect([0, 1, 2].map((b) => beats(0, b))).toEqual(['1:r', '1:r', '2.:r']);
    // Only rests now: R again would not ask.
    expect(cmd.notesUnderRests()).toEqual({ notes: 0, bars: 0 });
    expect(beats(0, 3)).toBe('');
    // The selection stays, so Ctrl+C or another command can follow.
    expect(getState().anchor).not.toBeNull();
  });

  it('only rests the selected beats of a bar that is partly selected', () => {
    for (const fret of [1, 2, 3]) {
      cmd.setFret(fret);
      cmd.moveBeat(1);
    }
    cmd.setCursor({ bar: 0, beat: 1 });
    setState({ anchor: { ...getState().cursor }, cursor: { ...getState().cursor, beat: 2 } });
    expect(cmd.notesUnderRests()).toEqual({ notes: 2, bars: 1 });
    cmd.toggleRest();
    expect(beats(0, 0)).toBe('4:0/1 4:r 4:r');
    // Without a selection there is nothing to ask.
    setState({ anchor: null });
    expect(cmd.notesUnderRests().notes).toBe(0);
  });

  it('Shift+R fills every selected bar', () => {
    cmd.setFret(1);
    cmd.setCursor({ bar: 1, beat: 0 });
    cmd.setFret(2);
    cmd.setCursor({ bar: 0, beat: 0 });
    setState({ anchor: { ...getState().cursor }, cursor: { ...getState().cursor, bar: 1, beat: Number.MAX_SAFE_INTEGER } });
    cmd.fillBarWithRests();
    expect([0, 1].map((b) => beats(0, b))).toEqual(['4:0/1 2.:r', '4:0/2 2.:r']);
  });
});

describe('picked notes', () => {
  /** A chord on strings 1–3 in bars 1 and 2 (the second one copied, not yet tied). */
  const chords = () => {
    for (const bar of [0, 1])
      for (const [string, fret] of [[1, 2], [2, 2], [3, 1]]) {
        cmd.setCursor({ bar, beat: 0, string });
        cmd.setFret(fret);
      }
  };
  const notes = (bar: number) => getState().song.tracks[0].bars[bar].voices[0].beats[0].notes;
  const at = (bar: number, string: number) => ({ track: 0, bar, voice: 0, beat: 0, string });

  it('ties a whole chord: click one note, Ctrl+click the others', () => {
    chords();
    cmd.setCursor(at(1, 1));
    cmd.togglePickedNote(at(1, 2));
    cmd.togglePickedNote(at(1, 3));
    // The note under the cursor came along with the first Ctrl+click.
    expect(getState().picked.map((p) => p.string)).toEqual([1, 2, 3]);
    cmd.toggleNoteFlag('tie');
    expect(notes(1).every((n) => n.tie)).toBe(true);
    expect(notes(0).some((n) => n.tie)).toBe(false);
    // Still picked: let ring comes off the same notes only.
    cmd.toggleNoteFlag('letRing');
    expect(notes(1).every((n) => n.letRing)).toBe(true);
    expect(notes(0).some((n) => n.letRing)).toBe(false);
    // Ctrl+click again takes a note out.
    cmd.togglePickedNote(at(1, 2));
    expect(getState().picked.map((p) => p.string)).toEqual([1, 3]);
    // A plain click (or arrow key) clears the picked notes, like Esc.
    cmd.setCursor({ bar: 2 });
    expect(getState().picked).toEqual([]);
  });

  it('picks the notes in a dragged rectangle; beat effects, delete and transpose use them', () => {
    chords();
    cmd.pickNotesBetween(at(0, 1), at(1, 2), []);
    expect(getState().picked.map((p) => `${p.bar}/${p.string}`)).toEqual(['0/1', '0/2', '1/1', '1/2']);
    cmd.toggleFadeIn();
    expect([0, 1].map((b) => getState().song.tracks[0].bars[b].voices[0].beats[0].fadeIn)).toEqual([true, true]);
    cmd.transpose(2);
    expect(notes(0).map((n) => n.fret)).toEqual([4, 4, 1]);
    cmd.deleteNotes();
    expect(notes(0).map((n) => n.string)).toEqual([3]);
    expect(notes(1).map((n) => n.string)).toEqual([3]);
    expect(getState().picked).toEqual([]);
  });

  it('only moves the cursor on Ctrl+click where there is no note', () => {
    chords();
    cmd.togglePickedNote(at(0, 5));
    expect(getState().picked).toEqual([]);
    expect(getState().cursor).toMatchObject({ bar: 0, string: 5 });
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

describe('batch 1 regressions', () => {
  it('keeps a tuplet that is longer than its bar in place instead of adding bars forever', () => {
    cmd.updateMasterBars('ts', { num: 2, den: 4 }, 0);
    cmd.setDuration(1);
    cmd.toggleTriplet(); // whole-note triplet: 2560 ticks in a 1920-tick bar
    cmd.setFret(5); // a new note is shortened to fit
    expect(beats(0, 0)).toBe('2:0/5');
    cmd.setCursor({ bar: 0, beat: 0 });
    cmd.insertBeat(); // an inserted beat keeps its length
    const st = getState();
    expect(st.song.masterBars.length).toBe(4);
    expect(beats(0, 0)).toBe('1:r');
    expect(beats(0, 1)).toBe('2:0/5');
  });

  it('stays dirty when an edit is merged into the step that was saved', () => {
    cmd.typeDigit(1);
    markSaved('song.ctab');
    expect(isDirty()).toBe(false);
    cmd.typeDigit(2); // merges with the saved step (two-digit fret)
    expect(beats()).toBe('4:0/12');
    expect(isDirty()).toBe(true);
  });

  it('stays dirty after undoing past the history limit', () => {
    for (let i = 0; i < 501; i++) cmd.setFret(i % 10);
    for (let i = 0; i < 600; i++) undo();
    expect(getState().undoStack.length).toBe(0);
    expect(isDirty()).toBe(true);
  });

  it('deletes every bar when the whole song is selected', () => {
    for (let b = 0; b < 4; b++) {
      cmd.setCursor({ bar: b, beat: 0 });
      cmd.setFret(b + 1);
    }
    setState({ anchor: { ...getState().cursor, bar: 0, beat: 0 } });
    cmd.deleteBars();
    const st = getState();
    expect(st.song.masterBars.length).toBe(1);
    expect(st.song.tracks.every((t) => t.bars.length === 1 && t.bars[0].voices[0].beats.length === 0)).toBe(true);
  });

  it('carries the last tempo change of the deleted bars to the next bar', () => {
    cmd.updateMasterBars('t', { tempo: 90 }, 1, 1);
    cmd.updateMasterBars('t', { tempo: 140 }, 2, 2);
    cmd.setCursor({ bar: 1 });
    setState({ anchor: { ...getState().cursor, bar: 2 } });
    cmd.deleteBars();
    expect(getState().song.masterBars[1].tempo).toBe(140);
  });

  it('does not run the plain key for an unbound Shift combination', () => {
    expect(findBinding('Shift+H')).toBeUndefined();
    expect(findBinding('Shift+Space')).toBeUndefined();
    expect(findBinding('Shift+H')?.command).not.toBe('note.hammer');
    // Symbols that need Shift on some layouts still work.
    expect(findBinding('Ctrl+Shift++')?.command).toBe('view.zoomIn');
    expect(findBinding('Shift+V')?.command).toBe('note.wideVibrato');
  });

  it('reads shifted digit keys as the symbol they type when that symbol has a binding', () => {
    const ev = (code: string, key: string, shiftKey = false, ctrlKey = false) =>
      eventToKeys({ code, key, shiftKey, ctrlKey, metaKey: false, altKey: false });
    expect(findBinding(ev('Digit1', '+', true)!)?.command).toBe('note.longer'); // Swiss "+"
    expect(findBinding(ev('Digit1', '1', true)!)?.arg).toBe(1); // AZERTY digit
    expect(findBinding(ev('Digit1', '&')!)?.arg).toBe(1); // AZERTY unshifted
    expect(findBinding(ev('Digit7', '7')!)?.arg).toBe(7);
  });

  it('duplicates a multi-track selection onto the same tracks when the cursor is on the lower one', () => {
    cmd.setCursor({ track: 0, bar: 0, beat: 0, string: 0 });
    cmd.setFret(3);
    cmd.setCursor({ track: 1, bar: 0, beat: 0, string: 0 });
    cmd.setFret(7);
    setState({ anchor: { ...getState().cursor, track: 0 } }); // cursor stays on track 1
    clip.duplicate();
    expect(beats(0, 1)).toBe('4:0/3');
    expect(beats(1, 1)).toBe('4:0/7');
  });

  it('ties each selected note to the previous note on its own string', () => {
    cmd.setCursor({ string: 0 });
    cmd.setFret(5);
    cmd.setCursor({ string: 1 });
    cmd.setFret(8);
    cmd.moveBeat(1);
    cmd.setCursor({ string: 0 });
    cmd.setFret(0);
    cmd.setCursor({ string: 1 });
    cmd.setFret(0);
    setState({ anchor: { ...getState().cursor, string: 0 } }); // select beat 2 (both notes)
    cmd.toggleNoteFlag('tie');
    expect(beats(0, 0)).toBe('4:0/5+1/8 4:0/5t+1/8t');
  });

  it('cuts the beat under the cursor when nothing is selected', () => {
    cmd.setFret(3);
    cmd.moveBeat(1);
    cmd.setFret(5);
    clip.cut();
    expect(beats()).toBe('4:0/3');
  });
});

describe('import (batch 2)', () => {
  it('keeps the first dynamic of a Guitar Pro file', () => {
    cmd.setFret(5);
    const song = structuredClone(getState().song);
    song.tracks[0].bars[0].voices[0].beats[0].dynamics = 'pp';
    const settings = new Settings();
    const gp = new exporter.Gp7Exporter().export(toAlphaTab(song, settings).score, settings);
    const back = importScoreBytes(gp, settings);
    expect(back.tracks[0].bars[0].voices[0].beats[0].dynamics).toBe('pp');
  });

  it('places the notes of a notation-only MusicXML staff on strings and reports what it left out', () => {
    const note = (step: string, octave: number, extra = '') =>
      `<note>${extra}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><type>quarter</type></note>`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
${note('E', 4)}${note('G', 4)}${note('C', 1)}${note('A', 3)}</measure></part></score-partwise>`;
    const warnings: string[] = [];
    const song = importScoreBytes(new TextEncoder().encode(xml), new Settings(), warnings);
    const t = song.tracks[0];
    expect(t.tuning.length).toBe(6);
    const pitches = t.bars[0].voices[0].beats.map((b) => b.notes.map((n) => t.tuning[n.string] + n.fret));
    // E4 = 64, G4 = 67, C1 is below a guitar, A3 = 57.
    expect(pitches).toEqual([[64], [67], [], [57]]);
    expect(warnings.join()).toMatch(/1 note .* did not fit/);
  });
});

describe('batch 3 regressions', () => {
  it('repairs bad values in a hand-edited file instead of crashing', () => {
    const s = JSON.parse(serializeSong(getState().song));
    delete s.version;
    delete s.tracks[0].tuning;
    s.tempo = 0;
    s.masterBars[0].num = 0;
    s.masterBars[1] = null;
    s.tracks[1].id = s.tracks[0].id;
    s.tracks[0].bars[0].voices = [
      { beats: [{ duration: 3, dots: 5, tuplet: [0, 2], notes: [{ string: 0, fret: 999 }, { string: 0, fret: 2 }, { string: 99, fret: 1 }, null] }] },
      { beats: [] },
      { beats: [] },
    ];
    s.tracks[1].eq = { low: 'loud', mid: 50, high: -50 };
    const song = parseSong(JSON.stringify(s));
    expect(song.tempo).toBe(120);
    expect(song.masterBars[0].num).toBe(4);
    expect(song.masterBars[1]).toEqual({ num: 4, den: 4, key: 0 });
    expect(song.tracks[0].tuning).toEqual([64, 59, 55, 50, 45, 40]);
    expect(song.tracks[1].id).not.toBe(song.tracks[0].id);
    const bar = song.tracks[0].bars[0];
    expect(bar.voices.length).toBe(2);
    expect(bar.voices[0].beats[0]).toEqual({ duration: 4, notes: [{ string: 0, fret: 30 }] });
    expect(song.tracks[1].eq).toEqual({ low: 0, mid: 12, high: -12 });
  });

  it('rejects files of a newer or unknown version with a clear message', () => {
    const s = JSON.parse(serializeSong(getState().song));
    expect(() => parseSong(JSON.stringify({ ...s, version: 2 }))).toThrow(/newer version/);
    expect(() => parseSong(JSON.stringify({ ...s, version: 'x' }))).toThrow(/unknown format/);
  });

  it('fills a bar exactly with seven 16th septuplets', () => {
    cmd.setDuration(16);
    cmd.setTuplet([7, 4]);
    for (let i = 0; i < 7; i++) {
      cmd.setFret(i);
      cmd.moveBeat(1);
    }
    cmd.setDuration(4);
    cmd.setTuplet(undefined);
    for (let i = 0; i < 3; i++) {
      cmd.setFret(0);
      cmd.moveBeat(1);
    }
    const st = getState();
    const v = st.song.tracks[0].bars[0].voices[0];
    expect(v.beats.length).toBe(10);
    expect(cmd.barStatus(st.song, { ...st.cursor, bar: 0, voice: 0 })).toBe('');
    expect(st.cursor.bar).toBe(1); // the bar is full, so the cursor moved on
  });

  it('reflows every bar whose durations changed, not only the first', () => {
    setState({ input: { duration: 8, dots: 0 } });
    for (let i = 0; i < 2; i++) {
      cmd.setFret(1);
      cmd.moveBeat(1);
    }
    cmd.setCursor({ bar: 1, beat: 0 });
    for (let i = 0; i < 8; i++) {
      cmd.setFret(2);
      cmd.moveBeat(1);
    }
    cmd.setCursor({ bar: 0, beat: 0 });
    setState({ anchor: { ...getState().cursor }, cursor: { ...getState().cursor, bar: 1, beat: 7 } });
    cmd.setDuration(4);
    const song = getState().song;
    for (let b = 0; b < song.masterBars.length; b++)
      expect(cmd.barStatus(song, { ...getState().cursor, bar: b, voice: 0 })).not.toBe('Bar too long');
  });

  it('gives the tied continuation of a note the new fret', () => {
    cmd.setDuration(2);
    cmd.setFret(0);
    cmd.moveBeat(1);
    cmd.setFret(1);
    cmd.setCursor({ bar: 0, beat: 1 });
    cmd.toggleDot(); // the second half becomes dotted: a quarter spills into bar 2, tied
    expect(beats(0, 1)).toBe('4:0/1t');
    cmd.setCursor({ bar: 0, beat: 1 });
    cmd.setFret(12);
    expect(beats(0, 1)).toBe('4:0/12t');
  });

  it('clamps tempo, time signature, capo and tuning given to the commands', () => {
    cmd.updateMeta({}, 100000);
    expect(getState().song.tempo).toBe(500);
    cmd.updateMasterBars('ts', { num: 0 }, 0, 0); // a cleared field keeps the bar's value
    expect(getState().song.masterBars[0].num).toBe(4);
    cmd.updateMasterBars('ts', { num: 99 }, 0, 0);
    expect(getState().song.masterBars[0].num).toBe(32);
    cmd.updateTrack(0, { capo: 99 });
    expect(getState().song.tracks[0].capo).toBe(24);
    cmd.retuneTrack(0, [140, 59, 55, 50, 45, 40, -5], undefined, false);
    expect(getState().song.tracks[0].tuning).toEqual([127, 59, 55, 50, 45, 40, 0]);
  });

  it('suggests file names Windows accepts', () => {
    const song = structuredClone(getState().song);
    song.meta.title = 'CON';
    expect(suggestedFileName(song, 'ctab')).toBe('_CON.ctab');
    song.meta.title = 'Song. ';
    expect(suggestedFileName(song, 'ctab')).toBe('Song.ctab');
  });
});

describe('command palette and shortcuts', () => {
  it('finds commands by fuzzy name, best match first', () => {
    const entries = paletteEntries();
    expect(searchPalette(entries, 'palm')[0].command).toBe('note.palmMute');
    expect(searchPalette(entries, 'pm')[0].command).toBe('note.palmMute');
    expect(searchPalette(entries, 'loop')[0].command).toBe('play.loop');
    expect(searchPalette(entries, 'zzzq')).toEqual([]);
    // Commands with a value are offered once per value, with their keys.
    const half = entries.find((e) => e.command === 'note.duration' && e.arg === 1)!;
    expect(half.label).toMatch(/Half/);
    expect(half.keys).toEqual(['Ctrl+2']);
    expect(entries.some((e) => e.command === 'note.digit')).toBe(false);
  });

  it('puts recently used commands first when nothing is typed', () => {
    const entries = paletteEntries();
    const list = searchPalette(entries, '', ['bar.clear|null']);
    expect(list[0].command).toBe('bar.clear');
  });

  it('applies changed shortcuts and takes a reassigned key from its old command', () => {
    try {
      setKeymapOverrides({ [bindingId('bar.clear')]: ['H'] });
      expect(findBinding('H')?.command).toBe('bar.clear');
      expect(bindingsFor('note.hammer')).toEqual([]);
      expect(bindingsFor('bar.clear')).toEqual(['H']);
      setKeymapOverrides({ [bindingId('play.metronome')]: [] });
      expect(bindingsFor('play.metronome')).toEqual([]);
      expect(findBinding('C')).toBeUndefined();
      // Fret digits stay.
      setKeymapOverrides({ [bindingId('note.digit', 1)]: ['Q'], [bindingId('bar.clear')]: ['5'] });
      expect(findBinding('1')?.command).toBe('note.digit');
      expect(findBinding('5')?.command).toBe('note.digit');
    } finally {
      setKeymapOverrides({});
    }
    expect(findBinding('H')?.command).toBe('note.hammer');
    expect(findBinding('Ctrl+Shift+P')?.command).toBe('app.palette');
    // Swiss "+" (Shift+1) still works when zoom in no longer uses Ctrl++.
    try {
      setKeymapOverrides({ [bindingId('view.zoomIn')]: ['Ctrl+Z'] });
      const swissPlus = eventToKeys({ key: '+', code: 'Digit1', shiftKey: true, ctrlKey: false, altKey: false, metaKey: false } as KeyboardEvent);
      expect(findBinding(swissPlus!)?.command).toBe('note.longer');
    } finally {
      setKeymapOverrides({});
    }
  });
});

describe('export (B5)', () => {
  it('exports a Guitar Pro file that imports back', () => {
    cmd.setFret(5);
    cmd.toggleNoteFlag('palmMute');
    const back = importScoreBytes(exportGuitarPro(getState().song), new Settings());
    expect(back.tracks.length).toBe(2);
    expect(back.tracks[0].tuning).toEqual(getState().song.tracks[0].tuning);
    const n = back.tracks[0].bars[0].voices[0].beats[0].notes[0];
    expect([n.fret, n.palmMute]).toEqual([5, true]);
  });

  it('exports drums as the same drums, not the drum at that position of the kit', () => {
    const song = newSong([{ kind: 'drums' }], 1);
    const lane = (id: number) => song.tracks[0].tuning.indexOf(id);
    song.tracks[0].bars[0].voices[0].beats = [
      { duration: 4, notes: [{ string: lane(42), fret: 0 }, { string: lane(36), fret: 0 }] },
      { duration: 4, notes: [{ string: lane(38), fret: 0 }, { string: lane(46), fret: 0 }] },
      { duration: 4, notes: [{ string: lane(49), fret: 0 }, { string: lane(51), fret: 0 }] },
      { duration: 4, notes: [{ string: lane(43), fret: 0 }, { string: lane(37), fret: 0 }] },
    ];
    const ids = (s: Song) => s.tracks[0].bars[0].voices[0].beats.map((b) => b.notes.map((x) => s.tracks[0].tuning[x.string]).sort());
    const back = importScoreBytes(exportGuitarPro(song), new Settings());
    expect(ids(back)).toEqual(ids(song));
  });

  it('keeps a gradual tempo change that starts at the tempo already playing', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 3);
    song.tempo = 96;
    Object.assign(song.masterBars[1], { tempo: 96, tempoRamp: true });
    song.masterBars[2].tempo = 72;
    const back = importScoreBytes(exportGuitarPro(song), new Settings());
    expect(back.masterBars.map((m) => [m.tempo, m.tempoRamp])).toEqual([
      [undefined, undefined],
      [96, true],
      [72, undefined],
    ]);
  });

  it('writes text tab with time-based spacing, techniques and a header', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }]);
    song.meta.title = 'Riff';
    const b = song.tracks[0].bars[0].voices[0];
    b.beats = [
      { duration: 8, notes: [{ string: 5, fret: 0, palmMute: true }], chord: 'Em' },
      { duration: 8, notes: [{ string: 4, fret: 3, hammer: true }] },
      { duration: 8, notes: [{ string: 4, fret: 5, slideOut: 'shift' }] },
      { duration: 8, notes: [{ string: 4, fret: 2 }] },
      { duration: 2, notes: [{ string: 2, fret: 7, bend: { kind: 'bend', points: [{ offset: 0, value: 0 }, { offset: 30, value: 4 }] } }] },
    ];
    song.masterBars[1].repeatStart = true;
    const text = asciiTab(song);
    const lines = text.split('\n');
    expect(lines[0]).toBe('Riff');
    expect(text).toContain('Tuning: E A D G B E');
    const row = (name: string) => lines.find((l) => l.startsWith(name + '|'))!;
    expect(row('E')).toMatch(/^E\|-0---/);
    expect(row('A')).toContain('3h---5\\---2');
    expect(row('G')).toContain('7b9');
    // Every staff line of a system has the same length.
    const staff = lines.filter((l) => /^[eBGDAE]\|/.test(l));
    expect(new Set(staff.slice(0, 6).map((l) => l.length)).size).toBe(1);
    expect(row('e')).toContain('|:-');
    expect(text).toContain('Em');
    // PM starts above the first palm-muted note.
    expect(text).toMatch(/\n {3}PM/);
    expect(text).toContain('h hammer-on');
  });

  it('wraps long songs and lines up both voices', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 12);
    const v = song.tracks[0].bars[0].voices;
    v[0].beats = [{ duration: 2, notes: [{ string: 0, fret: 1 }] }, { duration: 2, notes: [{ string: 0, fret: 3 }] }];
    v[1] = { beats: [{ duration: 4, notes: [] }, { duration: 4, notes: [] }, { duration: 4, notes: [{ string: 5, fret: 7 }] }] };
    const text = asciiTab(song, { header: false, width: 60 });
    const staff = text.split('\n').filter((l) => l.includes('|'));
    expect(Math.max(...staff.map((l) => l.length))).toBeLessThanOrEqual(60);
    expect(staff.length).toBeGreaterThan(6);
    // Bar 1: the half note on beat 3 and voice 2's quarter on beat 3 share a column.
    const e = staff.find((l) => l.startsWith('e|'))!;
    const low = staff.find((l) => l.startsWith('E|'))!;
    expect(e.indexOf('3')).toBe(low.indexOf('7'));
    expect(text).not.toContain('Tuning');
  });

  it('shows only the drum lanes that are played', () => {
    const song = newSong([{ kind: 'drums' }], 1);
    const lane = (id: number) => song.tracks[0].tuning.indexOf(id);
    song.tracks[0].bars[0].voices[0].beats = [
      { duration: 4, notes: [{ string: lane(42), fret: 0 }, { string: lane(36), fret: 0 }] },
      { duration: 4, notes: [{ string: lane(38), fret: 0, accent: 'normal' }] },
    ];
    const staff = asciiTab(song, { header: false }).split('\n').filter((l) => l.includes('|'));
    expect(staff.map((l) => l.slice(0, 3))).toEqual(['HH|', 'SN|', 'BD|']);
    expect(staff[1]).toContain('O');
    expect(staff[2]).toMatch(/^BD\|-o/);
  });
});

describe('grace notes (B1)', () => {
  const fillBar0 = (frets: number[]) => {
    for (const f of frets) {
      cmd.setFret(f);
      cmd.moveBeat(1);
    }
  };
  const voice0 = (bar = 0) => getState().song.tracks[0].bars[bar].voices[0];

  it('adds a grace note before the beat without changing the bar length', () => {
    fillBar0([1, 2, 3, 4]);
    setState({ cursor: { ...getState().cursor, bar: 0, beat: 2 } });
    cmd.graceNote();
    expect(getState().cursor.beat).toBe(2);
    cmd.setFret(5);
    const v = voice0();
    expect(v.beats.map((b) => b.grace ?? '-')).toEqual(['-', '-', 'before', '-', '-']);
    expect(v.beats[2].notes[0].fret).toBe(5);
    expect(voiceTicks(v)).toBe(barTicks(getState().song.masterBars[0]));
    expect(beats(0, 1)).toBe('');
    cmd.toggleGraceOnBeat();
    expect(voice0().beats[2].grace).toBe('on');
    // Shift+G on a grace note makes it a normal 16th; the end of the last beat is tied over.
    cmd.graceNote();
    expect(voice0().beats[2].grace).toBeUndefined();
    expect(beats(0, 1)).toBe('16:0/4t');
  });

  it('moves a grace note to the next bar together with its note', () => {
    fillBar0([1, 2, 3, 4]);
    setState({ cursor: { ...getState().cursor, bar: 0, beat: 3 } });
    cmd.graceNote();
    cmd.setFret(2);
    setState({ cursor: { ...getState().cursor, bar: 0, beat: 0 } });
    cmd.insertBeat();
    const next = getState().song.tracks[0].bars[1].voices[0].beats;
    expect(next[0].grace).toBe('before');
    expect(next[1].notes[0].fret).toBe(4);
    expect(voice0().beats.some((b) => b.grace)).toBe(false);
  });

  it('keeps grace notes through Guitar Pro, the .ctab file and text tab', () => {
    fillBar0([1, 2, 3, 4]);
    setState({ cursor: { ...getState().cursor, bar: 0, beat: 1 } });
    cmd.graceNote();
    cmd.setFret(0);
    const song = getState().song;
    const back = importScoreBytes(exportGuitarPro(song), new Settings());
    expect(back.tracks[0].bars[0].voices[0].beats.map((b) => b.grace ?? '-')).toEqual(['-', 'before', '-', '-', '-']);
    const raw = JSON.parse(serializeSong(song));
    raw.tracks[0].bars[0].voices[0].beats[0].grace = 'sideways';
    const parsed = parseSong(JSON.stringify(raw));
    expect(parsed.tracks[0].bars[0].voices[0].beats.map((b) => b.grace ?? '-')).toEqual(['-', 'before', '-', '-', '-']);
    const top = asciiTab(song, { header: false }).split('\n').find((l) => l.startsWith('e|'))!;
    expect(top).toMatch(/^e\|-1----0-2----3/);
  });
});

describe('recording sync points (B2)', () => {
  // Four 4/4 bars at 120 BPM: two seconds each; bars 2-3 repeated once.
  const lookups = [0, 1, 2, 1, 2, 3].map((bar, i) => ({ bar, startTick: i * 3840, endTick: (i + 1) * 3840, tempo: 120 }));
  const timeline = barTimeline(lookups);

  it('times the bars in play order', () => {
    expect(timeline.map((b) => [b.bar, b.start])).toEqual([[0, 0], [1, 2], [2, 4], [1, 6], [2, 8], [3, 10]]);
  });

  it('follows the offset alone, then stretches the recording between sync points', () => {
    expect(recordingAt(syncAnchors(timeline, { offsetMs: 1500 }), 3)).toEqual({ time: 4.5, slope: 1 });
    // The recording reaches bar 3 (first play at 4 s) at 9.5 s: 8 s of recording for 4 s of tab.
    const anchors = syncAnchors(timeline, { offsetMs: 1500, syncPoints: [{ bar: 2, ms: 9500 }] });
    expect(recordingAt(anchors, 2)).toEqual({ time: 5.5, slope: 2 });
    // Past the last point it keeps that speed.
    expect(recordingAt(anchors, 5).time).toBeCloseTo(11.5);
    // A point that would run the recording backwards is ignored.
    expect(syncAnchors(timeline, { offsetMs: 1500, syncPoints: [{ bar: 2, ms: 1000 }] }).length).toBe(1);
  });

  it('turns taps into sync points, replacing the tapped range and keeping first plays', () => {
    const ref = { offsetMs: 0, syncPoints: [{ bar: 1, ms: 2100 }, { bar: 3, ms: 9000 }] };
    const next = applyTaps(timeline, ref, [
      { index: 0, r: 0.25 },
      { index: 1, r: 2.4 },
      { index: 2, r: 4.6 },
      { index: 3, r: 6.7 }, // bar 2 (index 1) played again: its first tap counts
    ]);
    expect(next).toEqual({ offsetMs: 250, syncPoints: [{ bar: 1, ms: 2400 }, { bar: 2, ms: 4600 }, { bar: 3, ms: 9000 }] });
    // A mistimed tap that goes back in time is dropped.
    expect(applyTaps(timeline, { offsetMs: 0 }, [{ index: 1, r: 2 }, { index: 2, r: 1.5 }]).syncPoints).toEqual([{ bar: 1, ms: 2000 }]);
  });

  it('keeps valid sync points in the file and drops broken ones', () => {
    const s = JSON.parse(serializeSong(getState().song));
    s.reference = {
      path: 'C:/song.mp3',
      offsetMs: 500,
      volume: 1,
      syncPoints: [{ bar: 1, ms: 2600 }, { bar: 1, ms: 3000 }, { bar: 2, ms: 2000 }, { bar: 3, ms: 'x' }, { bar: 3, ms: 7000 }, { bar: 99, ms: 9000 }],
    };
    expect(parseSong(JSON.stringify(s)).reference?.syncPoints).toEqual([{ bar: 1, ms: 2600 }, { bar: 3, ms: 7000 }]);
  });
});

describe('song structure (B6)', () => {
  const playOrder = (song: ReturnType<typeof getState>['song']) => {
    const settings = new Settings();
    const { score } = toAlphaTab(song, settings);
    const file = new midi.MidiFile();
    const gen = new midi.MidiFileGenerator(score, settings, new midi.AlphaSynthMidiFileHandler(file));
    gen.generate();
    return gen.tickLookup.masterBars.map((m) => m.masterBar.index);
  };

  it('plays D.C. al Fine and Segno / D.S. al Coda / To Coda', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 4);
    song.masterBars[1].directions = ['fine'];
    song.masterBars[3].directions = ['daCapoAlFine'];
    expect(playOrder(song)).toEqual([0, 1, 2, 3, 0, 1]);
    const s2 = newSong([{ kind: 'guitar', strings: 6 }], 6);
    s2.masterBars[1].directions = ['segno'];
    s2.masterBars[2].directions = ['toCoda'];
    s2.masterBars[3].directions = ['dalSegnoAlCoda'];
    s2.masterBars[4].directions = ['coda'];
    expect(playOrder(s2)).toEqual([0, 1, 2, 3, 1, 2, 4, 5]);
  });

  it('keeps directions, the pickup bar and fermatas through Guitar Pro and the file', () => {
    cmd.setFret(5);
    cmd.toggleFermata();
    cmd.setBarProperties({ from: 0, to: 0, all: {}, first: { directions: ['segno'], pickup: true }, last: {} });
    const song = getState().song;
    expect(song.masterBars[0]).toMatchObject({ directions: ['segno'], pickup: true });
    expect(voiceFill(song.tracks[0].bars[0].voices[0], song.masterBars[0])).toBe('full');
    const back = importScoreBytes(exportGuitarPro(song), new Settings());
    expect(back.masterBars[0]).toMatchObject({ directions: ['segno'], pickup: true });
    expect(back.tracks[0].bars[0].voices[0].beats[0].fermata).toBe('medium');
    const raw = JSON.parse(serializeSong(song));
    raw.masterBars[1].pickup = true;
    raw.masterBars[1].directions = ['coda', 'sideways', 'coda'];
    raw.tracks[0].bars[0].voices[0].beats[0].fermata = 'forever';
    const parsed = parseSong(JSON.stringify(raw));
    expect(parsed.masterBars[0].pickup).toBe(true);
    expect(parsed.masterBars[1].pickup).toBeUndefined();
    expect(parsed.masterBars[1].directions).toEqual(['coda']);
    expect(parsed.tracks[0].bars[0].voices[0].beats[0].fermata).toBeUndefined();
    // Inserting a bar before the pickup makes the new first bar a normal one.
    setState({ cursor: { ...getState().cursor, bar: 0, beat: 0 } });
    cmd.insertBarBefore();
    expect(getState().song.masterBars.some((m) => m.pickup)).toBe(false);
  });

  it('shows directions in text tab and keeps the pickup bar short', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 2);
    song.masterBars[0].pickup = true;
    song.tracks[0].bars[0].voices[0].beats = [{ duration: 8, notes: [{ string: 0, fret: 3 }] }];
    song.masterBars[1].directions = ['coda', 'daCapoAlCoda'];
    const text = asciiTab(song, { header: false });
    expect(text).toContain('Coda');
    expect(text).toContain('D.C. al Coda');
    expect(text.split('\n').find((l) => l.startsWith('e|'))).toMatch(/^e\|-3---\|/);
  });
});

describe('lyrics (B7)', () => {
  const sung = () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 3);
    song.tracks[0].bars[0].voices[0].beats = [
      { duration: 4, notes: [{ string: 0, fret: 3 }] },
      { duration: 4, notes: [] },
      { duration: 4, notes: [{ string: 0, fret: 5 }] },
      { duration: 4, notes: [{ string: 0, fret: 5, tie: true }] },
    ];
    song.tracks[0].bars[1].voices[0].beats = [
      { duration: 16, grace: 'before', notes: [{ string: 0, fret: 2 }] },
      { duration: 2, notes: [{ string: 0, fret: 3 }] },
      { duration: 2, notes: [{ string: 0, fret: 7 }] },
    ];
    song.tracks[0].lyrics = [{ startBar: 0, text: 'Hel-lo  dark+ness' }];
    return song;
  };

  it('puts one syllable on each played note, skipping rests, ties and grace notes', () => {
    expect(lyricChunks('Hel-lo  dark+ness')).toEqual(['Hel-', 'lo', '', 'dark ness']);
    const song = sung();
    const t = song.tracks[0];
    const map = lyricsByBeat(t);
    const at = (bar: number, beat: number) => map.get(t.bars[bar].voices[0].beats[beat])?.[0];
    expect([at(0, 0), at(0, 1), at(0, 2), at(0, 3), at(1, 0), at(1, 1), at(1, 2)]).toEqual(['Hel-', undefined, 'lo', undefined, undefined, undefined, 'dark ness']);
    expect(chunksToText(['Hel-', 'lo', '', 'dark ness'])).toBe('Hel- lo  dark+ness');
  });

  it('keeps lyrics through Guitar Pro, the file and bar edits', () => {
    const song = sung();
    const back = importScoreBytes(exportGuitarPro(song), new Settings());
    const verses = back.tracks[0].lyrics!;
    expect(verses[0].startBar).toBe(0);
    expect(lyricChunks(verses[0].text)).toEqual(['Hel-', 'lo', '', 'dark ness']);
    const parsed = parseSong(serializeSong({ ...song, tracks: [{ ...song.tracks[0], lyrics: [{ startBar: 99, text: 'la' }, { startBar: 0, text: '  ' }] }] }));
    expect(parsed.tracks[0].lyrics).toEqual([{ startBar: 2, text: 'la' }]);
    loadDocument(song, null);
    setState({ cursor: { ...getState().cursor, bar: 0, beat: 0 } });
    cmd.insertBarBefore();
    expect(getState().song.tracks[0].lyrics?.[0].startBar).toBe(1);
  });

  it('writes the lyrics under the text tab', () => {
    const lines = asciiTab(sung(), { header: false }).split('\n');
    const e = lines.findIndex((l) => l.startsWith('e|'));
    const lyric = lines[e + 6];
    expect(lyric).toContain('Hel-');
    expect(lyric.indexOf('Hel-')).toBe(lines[e].indexOf('3'));
  });
});

describe('chords (B8)', () => {
  const STD = [64, 59, 55, 50, 45, 40];
  const first = (name: string, tuning = STD, capo = 0) => findVoicings(tuning, capo, parseChordName(name)!).map(shapeText);

  it('reads chord names', () => {
    expect(chordName(parseChordName('F#m7/E')!)).toBe('F#m7/E');
    expect(chordName(parseChordName('Bbmaj7')!)).toBe('Bbmaj7');
    expect(chordName(parseChordName('A#M7')!)).toBe('Bbmaj7');
    expect(chordName(parseChordName('Cmin')!)).toBe('Cm');
    expect(chordName(parseChordName('G/G')!)).toBe('G');
    expect(parseChordName('Hm')).toBeNull();
    expect(parseChordName('Cblah')).toBeNull();
  });

  it('finds the usual open shapes first', () => {
    expect(first('C')[0]).toBe('x32010');
    expect(first('Am')[0]).toBe('x02210');
    expect(first('G')[0]).toBe('320003');
    expect(first('E')[0]).toBe('022100');
    expect(first('D/F#')[0]).toMatch(/^2/);
    // Every shape is the chord: only its notes, with the root in the bass.
    for (const s of findVoicings(STD, 0, parseChordName('F')!)) {
      const low = [...s.frets].reverse();
      const pitches = s.frets.map((f, i) => (f >= 0 ? STD[i] + f : -1)).filter((p) => p >= 0);
      expect(pitches.every((p) => [0, 5, 9].includes(p % 12))).toBe(true);
      const bass = low.findIndex((f) => f >= 0);
      expect((STD[5 - bass] + low[bass]) % 12).toBe(5);
    }
    // With a capo, frets count from the capo: G shapes at capo 2 sound as A.
    expect(first('A', STD, 2)[0]).toBe('320003');
    // Bass: four strings, still finds shapes.
    expect(first('E5', [43, 38, 33, 28]).length).toBeGreaterThan(0);
  });

  it('names notes as a chord', () => {
    expect(identifyChord([48, 52, 55, 60, 64])).toBe('C');
    expect(identifyChord([45, 52, 57, 60, 64])).toBe('Am');
    expect(identifyChord([42, 50, 57, 62, 66])).toBe('D/F#');
    expect(identifyChord([40, 47])).toBe('E5');
    expect(identifyChord([60])).toBeNull();
  });

  it('sets a chord with its diagram, writes the notes, and keeps it through files', () => {
    loadDocument(newSong([{ kind: 'guitar', strings: 6 }], 2), null);
    const am = { frets: [0, 1, 2, 2, 0, -1], firstFret: 1 };
    cmd.setChord('Am', am, true);
    let st = getState();
    expect(st.song.tracks[0].chords).toEqual({ Am: am });
    expect(beats()).toMatch(/^4:0\/0\+1\/1\+2\/2\+3\/2\+4\/0/);
    expect(st.song.tracks[0].bars[0].voices[0].beats[0].chord).toBe('Am');
    expect(asciiTab(st.song)).toContain('Chords: Am x02210');

    // Shown above the staff with the diagram.
    const { score } = toAlphaTab(st.song, new Settings());
    const chord = score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!;
    expect(chord.showDiagram).toBe(true);
    expect(chord.strings).toEqual([0, 1, 2, 2, 0, -1]);

    const back = importScoreBytes(exportGuitarPro(st.song), new Settings());
    expect(back.tracks[0].chords?.Am?.frets).toEqual(am.frets);
    expect(parseSong(serializeSong(st.song)).tracks[0].chords).toEqual({ Am: am });
    const bad = parseSong(serializeSong({ ...st.song, tracks: [{ ...st.song.tracks[0], chords: { Am: { frets: [0, 1, 2] }, X: { frets: [99, 0, 0, 0, 0, 0] } } }] }));
    expect(bad.tracks[0].chords).toBeUndefined();

    // No diagram: the name stays, the diagram goes.
    cmd.setChord('Am', null);
    st = getState();
    expect(st.song.tracks[0].chords).toBeUndefined();
    expect(st.song.tracks[0].bars[0].voices[0].beats[0].chord).toBe('Am');

    // Retuning with the pitches kept moves the diagram too (down a whole step: frets +2).
    cmd.setChord('Am', am);
    cmd.retuneTrack(0, [62, 57, 53, 48, 43, 38], 'D standard', true);
    expect(shapeText(getState().song.tracks[0].chords!.Am)).toBe('x24432');
  });
});
