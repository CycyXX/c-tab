import { beforeEach, describe, expect, it } from 'vitest';
import { Settings, midi, model } from '@coderline/alphatab';
import * as cmd from '../src/renderer/src/editor/commands';
import { getState, loadDocument, setState } from '../src/renderer/src/editor/store';
import { eventToKeys, findBinding } from '../src/renderer/src/app/keymap';
import { newSong } from '../src/renderer/src/model/factory';
import { hairpinLevels, tempoRamps, whammyPreset, WHAMMY_PRESETS } from '../src/renderer/src/model/expression';
import { toAlphaTab } from '../src/renderer/src/engine/toAlphaTab';
import { importScoreBytes } from '../src/renderer/src/engine/fromAlphaTab';
import { exportGuitarPro } from '../src/renderer/src/io/gpExport';
import { parseSong, serializeSong } from '../src/renderer/src/io/ctabFile';
import { barTimeline } from '../src/renderer/src/engine/referenceSync';
import { slideInTicks } from '../src/renderer/src/engine/slideIn';
import { accentMetronome, HIGH, metronomeChannel, SOFT } from '../src/renderer/src/engine/metronomeAccent';
import type { Beat, Song } from '../src/renderer/src/model/types';

const q = (fret: number, extra: Partial<Beat> = {}): Beat => ({ duration: 4, notes: [{ string: 0, fret }], ...extra });

/** Note-on velocities and tempo events of a song's playback. */
function play(song: Song) {
  const { score } = toAlphaTab(song, new Settings());
  const file = new midi.MidiFile();
  new midi.MidiFileGenerator(score, new Settings(), new midi.AlphaSynthMidiFileHandler(file)).generate();
  const velocities = file.events.filter((e) => e.type === midi.MidiEventType.NoteOn).map((e) => (e as midi.NoteOnEvent).noteVelocity);
  const tempos = file.events
    .filter((e) => e.type === midi.MidiEventType.TempoChange)
    .map((e) => ({ tick: e.tick, bpm: (e as midi.TempoChangeEvent).beatsPerMinute }));
  return { score, velocities, tempos };
}

beforeEach(() => {
  loadDocument(newSong([{ kind: 'guitar', strings: 6 }], 4), null);
});

describe('hairpins', () => {
  it('ramps the loudness to the next marking, or two steps without one', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 2);
    const t = song.tracks[0];
    // p, crescendo over three beats, then ff.
    t.bars[0].voices[0].beats = [q(0, { dynamics: 'p', hairpin: 'cresc' }), q(1, { hairpin: 'cresc' }), q(2, { hairpin: 'cresc' }), q(3, { dynamics: 'ff' })];
    // A decrescendo with no marking after it: two steps down from ff, and it stays there.
    t.bars[1].voices[0].beats = [q(0, { hairpin: 'dim' }), q(1, { hairpin: 'dim' }), q(2), q(3)];
    const lv = hairpinLevels(t);
    const at = (bar: number, i: number) => lv.get(t.bars[bar].voices[0].beats[i]);
    // p = 2, ff = 6: 2, 3.33, 4.67 -> 2, 3, 5.
    expect([at(0, 0), at(0, 1), at(0, 2), at(0, 3)]).toEqual([2, 3, 5, undefined]);
    // ff = 6 down to f (5)... two steps: 6 -> 4 over two beats: 6, 5; then 4 holds.
    expect([at(1, 0), at(1, 1), at(1, 2), at(1, 3)]).toEqual([6, 5, 4, 4]);

    // Playback: the notes get louder over the crescendo and softer after the decrescendo.
    const v = play(song).velocities;
    expect(v[0]).toBeLessThan(v[1]);
    expect(v[1]).toBeLessThan(v[2]);
    expect(v[2]).toBeLessThan(v[3]);
    expect(v[4]).toBeGreaterThan(v[5]);
    expect(v[6]).toBeLessThan(v[3]);

    // Drawn as one hairpin per run.
    const { score } = toAlphaTab(song, new Settings());
    const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
    expect(beats.slice(0, 3).every((b) => b.crescendo === model.CrescendoType.Crescendo)).toBe(true);
    expect(beats[3].crescendo).toBe(model.CrescendoType.None);
  });

  it('toggles over the selection with < and >', () => {
    for (let i = 0; i < 4; i++) {
      cmd.setFret(i);
      cmd.moveBeat(1);
    }
    setState({ anchor: { ...getState().cursor, bar: 0, beat: 0 }, cursor: { ...getState().cursor, bar: 0, beat: 2 } });
    const run = (key: string) => {
      const b = findBinding(eventToKeys({ key, code: key === '<' ? 'Comma' : 'Period', shiftKey: true, ctrlKey: false, altKey: false, metaKey: false } as KeyboardEvent)!);
      expect(b?.command).toBe(key === '<' ? 'beat.crescendo' : 'beat.decrescendo');
      cmd.toggleHairpin(key === '<' ? 'cresc' : 'dim');
    };
    run('<');
    expect(getState().song.tracks[0].bars[0].voices[0].beats.map((b) => b.hairpin)).toEqual(['cresc', 'cresc', 'cresc', undefined]);
    run('>');
    expect(getState().song.tracks[0].bars[0].voices[0].beats[0].hairpin).toBe('dim');
    cmd.toggleHairpin('dim');
    expect(getState().song.tracks[0].bars[0].voices[0].beats[0].hairpin).toBeUndefined();
  });
});

describe('tempo ramps', () => {
  const ramped = () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 4);
    song.tempo = 100;
    song.masterBars[0].tempoRamp = true;
    song.masterBars[2].tempo = 140;
    for (const t of song.tracks) for (const b of t.bars) b.voices[0].beats = [q(0), q(0), q(0), q(0)];
    return song;
  };

  it('changes the tempo every eighth note up to the next tempo', () => {
    const { starts, steps } = tempoRamps(ramped());
    expect(starts.get(0)).toBe('accel');
    // Two bars of 4/4 = 3840 ticks; at the middle (bar 2 start) halfway: 120.
    expect(steps.get(1)?.[0]).toEqual({ ratio: 0, bpm: 120 });
    expect(steps.get(0)?.[0]).toEqual({ ratio: 0.125, bpm: 102.5 });
    expect(steps.has(2)).toBe(false);

    const { score, tempos } = play(ramped());
    const bpms = tempos.map((t) => t.bpm);
    expect(bpms[0]).toBe(100);
    expect(bpms[bpms.length - 1]).toBe(140);
    for (let i = 1; i < bpms.length; i++) expect(bpms[i]).toBeGreaterThan(bpms[i - 1]);
    expect(bpms.length).toBe(16 + 1);
    // Only the real tempos are shown, the first as "accel.".
    const first = score.masterBars[0].tempoAutomations[0];
    expect(first.text).toBe('accel.');
    expect(first.isLinear).toBe(true);
    expect(score.masterBars[1].tempoAutomations.every((a) => !a.isVisible)).toBe(true);
  });

  it('slows down as rit., and does nothing without a later tempo', () => {
    const song = ramped();
    song.masterBars[2].tempo = 80;
    expect(tempoRamps(song).starts.get(0)).toBe('rit');
    delete song.masterBars[2].tempo;
    expect(tempoRamps(song).starts.size).toBe(0);
  });

  it('times the bars of the reference recording along the ramp', () => {
    // 4/4 bar, 120 for the first half and 60 for the second: 1 s + 2 s.
    const tl = barTimeline([
      { bar: 0, startTick: 0, endTick: 3840, tempo: 120, tempoChanges: [{ tick: 0, tempo: 120 }, { tick: 1920, tempo: 60 }] },
      { bar: 1, startTick: 3840, endTick: 7680, tempo: 60 },
    ]);
    expect(tl.map((b) => b.start)).toEqual([0, 3]);
  });

  it('keeps the ramp through Guitar Pro and the file', () => {
    const back = importScoreBytes(exportGuitarPro(ramped()), new Settings());
    expect(back.masterBars[0].tempoRamp).toBe(true);
    expect(back.masterBars[2].tempo).toBe(140);
    expect(back.masterBars[1].tempo).toBeUndefined();
    const parsed = parseSong(serializeSong({ ...ramped(), masterBars: ramped().masterBars.map((m, i) => (i === 1 ? { ...m, tempoRamp: true } : m)) }));
    expect(parsed.masterBars[0].tempoRamp).toBe(true);
    // Bar 2 has no tempo of its own, so it cannot start a ramp.
    expect(parsed.masterBars[1].tempoRamp).toBeUndefined();
  });
});

describe('whammy bar, rasgueado and fingering', () => {
  const marked = () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 1);
    song.tracks[0].bars[0].voices[0].beats = [
      { duration: 4, notes: [{ string: 3, fret: 2, leftFinger: 1, rightFinger: 'i' }], whammy: { points: WHAMMY_PRESETS[0].points(4) } },
      { duration: 4, notes: [{ string: 0, fret: 0 }, { string: 1, fret: 1 }, { string: 2, fret: 2 }], rasgueado: 'miiTriplet' },
      { duration: 2, notes: [{ string: 5, fret: 3, leftFinger: 0 }] },
    ];
    return song;
  };

  it('converts them for alphaTab and plays the whammy dive', () => {
    const { score } = toAlphaTab(marked(), new Settings());
    const [a, b, c] = score.tracks[0].staves[0].bars[0].voices[0].beats;
    expect(a.hasWhammyBar).toBe(true);
    expect(a.whammyBarPoints!.map((p) => p.value)).toEqual([0, -4, -4]);
    expect(a.notes[0].leftHandFinger).toBe(model.Fingers.IndexFinger);
    expect(a.notes[0].rightHandFinger).toBe(model.Fingers.IndexFinger);
    expect(b.rasgueado).toBe(model.Rasgueado.MiiTriplet);
    expect(c.notes[0].leftHandFinger).toBe(model.Fingers.Thumb);

    const file = new midi.MidiFile();
    new midi.MidiFileGenerator(score, new Settings(), new midi.AlphaSynthMidiFileHandler(file)).generate();
    const bends = file.events.filter((e) => e.type === midi.MidiEventType.PitchBend).map((e) => (e as midi.PitchBendEvent).value);
    expect(Math.min(...bends)).toBeLessThan(8192 - 900);
  });

  it('keeps them through Guitar Pro and the file, and drops bad values', () => {
    const back = importScoreBytes(exportGuitarPro(marked()), new Settings()).tracks[0].bars[0].voices[0].beats;
    expect(back[0].whammy?.points.map((p) => p.value)).toEqual([0, -4, -4]);
    expect(whammyPreset(back[0].whammy!.points)).toEqual({ id: 'dive', amount: 4 });
    expect(back[0].notes[0]).toMatchObject({ leftFinger: 1, rightFinger: 'i' });
    expect(back[1].rasgueado).toBe('miiTriplet');
    expect(back[2].notes[0].leftFinger).toBe(0);

    const song = marked();
    expect(parseSong(serializeSong(song)).tracks[0].bars[0].voices[0].beats).toEqual(song.tracks[0].bars[0].voices[0].beats);
    const bad = marked();
    const b = bad.tracks[0].bars[0].voices[0].beats as unknown as Record<string, unknown>[];
    b[0].whammy = { points: [{ offset: 0, value: -999 }] };
    b[1].rasgueado = 'nope';
    (b[2].notes as Record<string, unknown>[])[0].leftFinger = 7;
    b[2].hairpin = 'loud';
    const fixed = parseSong(serializeSong(bad)).tracks[0].bars[0].voices[0].beats;
    expect(fixed[0].whammy?.points[0].value).toBe(-32);
    expect(fixed[1].rasgueado).toBeUndefined();
    expect(fixed[2].notes[0].leftFinger).toBeUndefined();
    expect(fixed[2].hairpin).toBeUndefined();
  });

  it('sets them with the commands', () => {
    cmd.setFret(5);
    cmd.setWhammy({ points: WHAMMY_PRESETS[1].points(2) });
    cmd.setRasgueado('ii');
    cmd.setLeftFinger(3);
    cmd.setRightFinger('a');
    const beat = getState().song.tracks[0].bars[0].voices[0].beats[0];
    expect(beat.whammy?.points.map((p) => p.value)).toEqual([0, -2, 0]);
    expect(beat.rasgueado).toBe('ii');
    expect(beat.notes[0]).toMatchObject({ leftFinger: 3, rightFinger: 'a' });
    cmd.setLeftFinger(undefined);
    expect(getState().song.tracks[0].bars[0].voices[0].beats[0].notes[0].leftFinger).toBeUndefined();
  });
});

describe('volume swell', () => {
  it('fades the beat in from silence, and comes off again', () => {
    cmd.setFret(5);
    cmd.toggleFadeIn();
    const song = getState().song;
    expect(song.tracks[0].bars[0].voices[0].beats[0].fadeIn).toBe(true);
    const { score } = toAlphaTab(song, new Settings());
    expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].fade).toBe(model.FadeType.FadeIn);
    // Playback: the expression controller (11) rises from 0.
    const file = new midi.MidiFile();
    new midi.MidiFileGenerator(score, new Settings(), new midi.AlphaSynthMidiFileHandler(file)).generate();
    const expr = file.events
      .filter((e) => e.type === midi.MidiEventType.ControlChange && (e as midi.ControlChangeEvent).controller === 11)
      .map((e) => (e as midi.ControlChangeEvent).value);
    expect(Math.min(...expr)).toBe(0);
    cmd.toggleFadeIn();
    expect(getState().song.tracks[0].bars[0].voices[0].beats[0].fadeIn).toBeUndefined();
  });

  it('swells a chord tied into the next bar once, over both bars', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 3);
    const chord = (tie: boolean): Beat => ({
      duration: 1,
      fadeIn: true, // copied with the chord: it must not start the swell again
      notes: [
        { string: 3, fret: 2, ...(tie ? { tie: true } : {}) },
        { string: 4, fret: 2, ...(tie ? { tie: true } : {}) },
      ],
    });
    song.tracks[0].bars[0].voices[0].beats = [chord(false)];
    song.tracks[0].bars[1].voices[0].beats = [chord(true)];
    song.tracks[0].bars[2].voices[0].beats = [q(0, { fadeIn: true }), q(2, { fadeIn: true })];
    const { score } = toAlphaTab(song, new Settings());
    const beat = (bar: number, i = 0) => score.tracks[0].staves[0].bars[bar].voices[0].beats[i];
    expect(beat(0).fade).toBe(model.FadeType.FadeIn);
    expect(beat(1).fade).toBe(model.FadeType.None);
    // Separate notes each swell on their own.
    expect(beat(2, 1).fade).toBe(model.FadeType.FadeIn);

    const file = new midi.MidiFile();
    new midi.MidiFileGenerator(score, new Settings(), new midi.AlphaSynthMidiFileHandler(file)).generate();
    const bar = 4 * 960;
    const expr = file.events
      .filter((e) => e.type === midi.MidiEventType.ControlChange && (e as midi.ControlChangeEvent).controller === 11)
      .map((e) => ({ tick: e.tick, value: (e as midi.ControlChangeEvent).value }));
    // After the track's starting level, one rise from silence, reaching full volume in the
    // second bar, never falling back.
    const all = expr.filter((e) => e.tick < 2 * bar);
    const held = all.slice(all.findIndex((e) => e.value === 0));
    expect(held[0].tick).toBe(0);
    // (Each event is sent on both of the track's channels.)
    const zeros = (list: { tick: number; value: number }[]) => new Set(list.filter((e) => e.value === 0).map((e) => e.tick)).size;
    expect(zeros(held)).toBe(1);
    expect(held.every((e, i) => i === 0 || e.value >= held[i - 1].value)).toBe(true);
    expect(held.find((e) => e.value === 127)!.tick).toBeGreaterThan(bar);
    // The quarter notes in bar 3 start from silence each.
    expect(zeros(expr.filter((e) => e.tick >= 2 * bar))).toBe(2);
  });

  it('has a key, and keeps through Guitar Pro and the file', () => {
    expect(findBinding('Shift+W')?.command).toBe('beat.swell');
    const song = newSong([{ kind: 'guitar', strings: 6 }], 1);
    song.tracks[0].bars[0].voices[0].beats = [q(3, { fadeIn: true }), q(5)];
    const back = importScoreBytes(exportGuitarPro(song), new Settings()).tracks[0].bars[0].voices[0].beats;
    expect(back[0].fadeIn).toBe(true);
    expect(back[1].fadeIn).toBeUndefined();
    expect(parseSong(serializeSong(song)).tracks[0].bars[0].voices[0].beats[0].fadeIn).toBe(true);
    (song.tracks[0].bars[0].voices[0].beats[1] as unknown as Record<string, unknown>).fadeIn = 'yes';
    expect(parseSong(serializeSong(song)).tracks[0].bars[0].voices[0].beats[1].fadeIn).toBeUndefined();
  });
});

describe('slide in', () => {
  it('cycles from below, from above and off with I, also on picked notes', () => {
    expect(findBinding('I')?.command).toBe('note.slideIn');
    cmd.setFret(5);
    const note = () => getState().song.tracks[0].bars[0].voices[0].beats[0].notes[0];
    cmd.cycleSlideIn();
    expect(note().slideIn).toBe('below');
    const { score } = toAlphaTab(getState().song, new Settings());
    expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].slideInType).toBe(model.SlideInType.IntoFromBelow);
    cmd.cycleSlideIn();
    expect(note().slideIn).toBe('above');
    cmd.cycleSlideIn();
    expect(note().slideIn).toBeUndefined();

    // A whole chord at once.
    cmd.setCursor({ string: 1 });
    cmd.setFret(5);
    cmd.togglePickedNote({ ...getState().cursor, string: 0 });
    cmd.cycleSlideIn();
    expect(getState().song.tracks[0].bars[0].voices[0].beats[0].notes.map((n) => n.slideIn)).toEqual(['below', 'below']);
    // Kept in the file and through Guitar Pro.
    const song = getState().song;
    expect(parseSong(serializeSong(song)).tracks[0].bars[0].voices[0].beats[0].notes[0].slideIn).toBe('below');
    expect(importScoreBytes(exportGuitarPro(song), new Settings()).tracks[0].bars[0].voices[0].beats[0].notes[1].slideIn).toBe('below');
  });
});

describe('slide in playback', () => {
  it('starts just before the beat below the note and lands on it on the beat', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 1);
    // A quarter, then a half note slid into from below on beat 2, then a quarter.
    song.tracks[0].bars[0].voices[0].beats = [q(3), { duration: 2, notes: [{ string: 0, fret: 5, slideIn: 'below' }] }, q(7)];
    const { score } = toAlphaTab(song, new Settings());
    const file = new midi.MidiFile();
    new midi.MidiFileGenerator(score, new Settings(), new midi.AlphaSynthMidiFileHandler(file)).generate();
    const key = score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].realValue;
    const on = file.events.filter((e) => e.type === midi.MidiEventType.NoteOn && (e as midi.NoteOnEvent).noteKey === key);
    const lead = slideInTicks(120);
    expect(lead).toBeGreaterThan(100);
    expect(lead).toBeLessThanOrEqual(240);
    // The note starts before its beat (960)…
    expect(on.map((e) => e.tick)).toEqual([960 - lead]);
    // …below its pitch, and the pitch reaches it on the beat and stays there.
    const bends = file.events
      .filter((e) => e.type === midi.MidiEventType.PerNotePitchBend && (e as midi.NoteBendEvent).noteKey === key)
      .map((e) => ({ tick: e.tick, value: (e as midi.NoteBendEvent).value }));
    const start = bends.filter((b) => b.tick === 960 - lead).map((b) => b.value);
    const centre = bends[bends.length - 1].value;
    expect(Math.min(...start)).toBeLessThan(centre);
    expect(bends.filter((b) => b.tick >= 960).every((b) => b.value === centre)).toBe(true);
    expect(bends[bends.length - 1].tick).toBe(960);
  });
});

describe('metronome accent', () => {
  it('makes the first beat of every bar louder and higher, also after a change of time', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 3);
    song.masterBars[2] = { ...song.masterBars[2], num: 3, den: 4 };
    song.tracks[0].bars[0].voices[0].beats = [q(3)];
    const { score } = toAlphaTab(song, new Settings());
    const file = new midi.MidiFile();
    new midi.MidiFileGenerator(score, new Settings(), new midi.AlphaSynthMidiFileHandler(file)).generate();
    const channel = metronomeChannel(file);
    expect(accentMetronome(file)).toBe(3);
    // Adding only volume and pitch messages leaves the metronome on its channel.
    expect(metronomeChannel(file)).toBe(channel);
    const on = (type: number) => file.events.filter((e) => e.type === type && (e as midi.ControlChangeEvent).channel === channel);
    const volume = on(midi.MidiEventType.ControlChange).map((e) => [e.tick, (e as midi.ControlChangeEvent).value]);
    expect(volume.filter(([, v]) => v === 127).map(([t]) => t)).toEqual([0, 3840, 7680]);
    const high = on(midi.MidiEventType.PitchBend).filter((e) => (e as midi.PitchBendEvent).value === HIGH).map((e) => e.tick);
    expect(high).toEqual([0, 3840, 7680]);
    // Each first-beat click comes after its accent, and the other beats are softer.
    const events = file.events;
    for (const tick of [0, 3840, 7680]) {
      const click = events.findIndex((e) => e.type === midi.MidiEventType.AlphaTabMetronome && e.tick === tick);
      const loud = events.findIndex((e) => e.type === midi.MidiEventType.ControlChange && e.tick === tick && (e as midi.ControlChangeEvent).value === 127);
      expect(loud).toBeLessThan(click);
    }
    expect(volume.find(([t]) => t === 480)).toEqual([480, SOFT]);
    expect(events.every((e, i, all) => i === 0 || all[i - 1].tick <= e.tick)).toBe(true);
  });
});
