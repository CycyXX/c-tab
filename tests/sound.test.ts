import { describe, expect, it } from 'vitest';
import { Settings, midi } from '@coderline/alphatab';
import { toAlphaTab } from '../src/renderer/src/engine/toAlphaTab';
import { HUMANIZE, barSpans, humanizeMidi } from '../src/renderer/src/engine/humanize';
import { impulseResponse } from '../src/renderer/src/engine/masterFx';
import { scaleAttenuation } from '../src/renderer/src/engine/soundFont';
import { newSong } from '../src/renderer/src/model/factory';
import type { Song } from '../src/renderer/src/model/types';

function riffSong(): Song {
  const song = newSong([{ kind: 'guitar', strings: 6 }, { kind: 'drums' }], 2);
  song.masterBars[0].repeatStart = true;
  song.masterBars[1].repeatEnd = 2;
  // Strings: 0 = high E … 5 = low E.
  song.tracks[0].bars[0].voices[0].beats = [
    { duration: 4, notes: [{ string: 5, fret: 0 }, { string: 4, fret: 2 }, { string: 3, fret: 2 }] },
    ...Array.from({ length: 6 }, (_, i) => ({ duration: 8 as const, notes: [{ string: 5, fret: i % 3, palmMute: i % 2 === 0 }] })),
  ];
  song.tracks[0].bars[1].voices[0].beats = [
    { duration: 2, pick: 'up' as const, notes: [{ string: 2, fret: 0 }, { string: 1, fret: 1 }, { string: 0, fret: 0 }] },
    { duration: 2, notes: [{ string: 0, fret: 12, bend: { kind: 'bend', points: [{ offset: 0, value: 0 }, { offset: 30, value: 4 }] } }] },
  ];
  song.tracks[1].bars[0].voices[0].beats = Array.from({ length: 8 }, () => ({ duration: 8 as const, notes: [{ string: 6, fret: 0 }] }));
  return song;
}

interface NoteRec {
  on: midi.NoteOnEvent;
  tick: number;
  velocity: number;
  off: number;
}

function generate(song: Song) {
  const { score } = toAlphaTab(song, new Settings());
  const file = new midi.MidiFile();
  const gen = new midi.MidiFileGenerator(score, new Settings(), new midi.AlphaSynthMidiFileHandler(file));
  gen.generate();
  const notes: NoteRec[] = [];
  const open = new Map<number, NoteRec[]>();
  for (const e of file.events) {
    if (e.type === midi.MidiEventType.NoteOn) {
      const on = e as midi.NoteOnEvent;
      const rec = { on, tick: on.tick, velocity: on.noteVelocity, off: -1 };
      notes.push(rec);
      const k = on.channel * 128 + on.noteKey;
      open.set(k, [...(open.get(k) ?? []), rec]);
    } else if (e.type === midi.MidiEventType.NoteOff) {
      const off = e as midi.NoteOffEvent;
      const rec = open.get(off.channel * 128 + off.noteKey)?.shift();
      if (rec) rec.off = off.tick;
    }
  }
  return { file, score, spans: barSpans(gen.tickLookup), notes };
}

describe('humanize', () => {
  it('only delays notes, keeps them inside their length and keeps events sorted', () => {
    const { file, score, spans, notes } = generate(riffSong());
    expect(notes.length).toBeGreaterThan(20);
    humanizeMidi(file, score, spans);
    for (const n of notes) {
      expect(n.on.tick).toBeGreaterThanOrEqual(n.tick);
      expect(n.on.tick - n.tick).toBeLessThanOrEqual((n.off - n.tick) / 2);
      expect(n.on.tick).toBeLessThan(n.off);
      expect(n.on.noteVelocity).toBeGreaterThanOrEqual(1);
      expect(n.on.noteVelocity).toBeLessThanOrEqual(127);
      // At most about ±6 dB.
      expect(n.on.noteVelocity / n.velocity).toBeGreaterThan(0.5);
      expect(n.on.noteVelocity / n.velocity).toBeLessThan(2);
    }
    const ticks = file.tracks[0].events.map((e) => e.tick);
    expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
    // Something actually changed.
    expect(notes.some((n) => n.on.tick !== n.tick)).toBe(true);
    expect(new Set(notes.map((n) => n.on.noteVelocity)).size).toBeGreaterThan(3);
  });

  it('strums chords: low to high on a downstroke, high to low on an upstroke', () => {
    const { file, score, spans, notes } = generate(riffSong());
    humanizeMidi(file, score, spans);
    const chordAt = (tick: number) => notes.filter((n) => n.tick === tick && n.on.channel !== 9).sort((a, b) => a.on.noteKey - b.on.noteKey);
    const down = chordAt(0);
    expect(down.length).toBe(3);
    expect(down[0].on.tick).toBeLessThan(down[1].on.tick);
    expect(down[1].on.tick).toBeLessThan(down[2].on.tick);
    const bar2 = spans[1].start;
    const up = chordAt(bar2);
    expect(up.length).toBe(3);
    expect(up[2].on.tick).toBeLessThan(up[1].on.tick);
    expect(up[1].on.tick).toBeLessThan(up[0].on.tick);
  });

  it('plays repeats with the same variations each time the song is generated', () => {
    const a = generate(riffSong());
    const b = generate(riffSong());
    humanizeMidi(a.file, a.score, a.spans);
    humanizeMidi(b.file, b.score, b.spans);
    expect(a.notes.map((n) => [n.on.tick, n.on.noteVelocity])).toEqual(b.notes.map((n) => [n.on.tick, n.on.noteVelocity]));
  });

  it('makes palm mutes softer than open notes on average', () => {
    const { file, score, spans, notes } = generate(riffSong());
    humanizeMidi(file, score, spans, { ...HUMANIZE, velocityJitterDb: 0 });
    // The six 8th notes of bar 1 (first pass), alternating palm mute.
    const eighths = notes.filter((n) => n.on.channel !== 9 && n.tick >= 960 && n.tick < 3840 && n.velocity > 0);
    const ratio = (pm: boolean) => {
      const sel = eighths.filter((_, i) => (i % 2 === 0) === pm);
      return sel.reduce((s, n) => s + n.on.noteVelocity / n.velocity, 0) / sel.length;
    };
    expect(eighths.length).toBe(6);
    expect(ratio(true)).toBeLessThan(ratio(false));
  });
});

describe('reverb impulse response', () => {
  it('is stereo, decays and is deterministic', () => {
    const [l, r] = impulseResponse(44100, 2, 1.5);
    expect(l.length).toBe(88200);
    expect(r.length).toBe(88200);
    const energy = (a: Float32Array, from: number, to: number) => a.slice(from, to).reduce((s, v) => s + v * v, 0);
    expect(energy(l, 70000, 88200)).toBeLessThan(energy(l, 0, 18200) / 1000);
    expect(l.every(Number.isFinite)).toBe(true);
    expect(Array.from(l.slice(1000, 1010))).not.toEqual(Array.from(r.slice(1000, 1010)));
    expect(impulseResponse(44100, 2, 1.5)[0]).toEqual(l);
  });
});

describe('SoundFont attenuation correction', () => {
  /** Builds a minimal RIFF/sfbk with pgen and igen chunks. */
  function fakeSoundFont(gens: [number, number][]) {
    const gen = (id: string) => {
      const b = new Uint8Array(8 + gens.length * 4);
      const dv = new DataView(b.buffer);
      for (let i = 0; i < 4; i++) b[i] = id.charCodeAt(i);
      dv.setUint32(4, gens.length * 4, true);
      gens.forEach(([op, amt], i) => {
        dv.setUint16(8 + i * 4, op, true);
        dv.setInt16(10 + i * 4, amt, true);
      });
      return b;
    };
    const pdtaBody = [gen('pgen'), gen('igen')];
    const pdtaLen = 4 + pdtaBody.reduce((s, b) => s + b.length, 0);
    const out = new Uint8Array(12 + 8 + pdtaLen);
    const dv = new DataView(out.buffer);
    const put = (o: number, s: string) => [...s].forEach((c, i) => (out[o + i] = c.charCodeAt(0)));
    put(0, 'RIFF');
    dv.setUint32(4, 4 + 8 + pdtaLen, true);
    put(8, 'sfbk');
    put(12, 'LIST');
    dv.setUint32(16, pdtaLen, true);
    put(20, 'pdta');
    let o = 24;
    for (const b of pdtaBody) {
      out.set(b, o);
      o += b.length;
    }
    return out;
  }

  it('scales initialAttenuation (generator 48) to 40 % and leaves other generators alone', () => {
    const sf = fakeSoundFont([
      [48, 200],
      [8, 8080],
      [48, 150],
    ]);
    expect(scaleAttenuation(sf)).toBe(4);
    const dv = new DataView(sf.buffer);
    const pgen = 24 + 8;
    expect(dv.getInt16(pgen + 2, true)).toBe(80);
    expect(dv.getInt16(pgen + 6, true)).toBe(8080);
    expect(dv.getInt16(pgen + 10, true)).toBe(60);
    const igen = pgen + 12 + 8;
    expect(dv.getInt16(igen + 2, true)).toBe(80);
  });
});
