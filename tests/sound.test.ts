import { describe, expect, it } from 'vitest';
import { Settings, midi } from '@coderline/alphatab';
import { toAlphaTab, trackChannels } from '../src/renderer/src/engine/toAlphaTab';
import { HUMANIZE, barSpans, humanizeMidi } from '../src/renderer/src/engine/humanize';
import { FilterChain, FxMixer } from '../src/renderer/src/engine/fx/dsp';
import { SOUND_VOICING, channelEffects, trackFilters } from '../src/renderer/src/engine/fx/bridge';
import { DELAY_TIMES, trackEffects } from '../src/renderer/src/model/instruments';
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

describe('default sounds', () => {
  it('new guitar tracks use Clean Guitar, bass tracks Finger Bass', () => {
    const song = newSong([{ kind: 'guitar', strings: 7 }, { kind: 'bass', strings: 5 }, { kind: 'drums' }], 1);
    expect(song.tracks.map((t) => t.program)).toEqual([27, 33, 0]);
  });
});

describe('track effects', () => {
  const SR = 44100;
  const FRAMES = 64;
  /** Runs the mixer block by block; `input(ch, block)` gives a channel's block or null. */
  function run(mixer: FxMixer, blocks: number, input: (ch: number, block: number) => Float32Array | null, bpm = 120) {
    const out = new Float32Array(blocks * FRAMES * 2);
    for (let b = 0; b < blocks; b++) {
      for (const ch of [0, 1]) {
        const src = input(ch, b);
        if (src) mixer.target(ch, FRAMES).set(src);
      }
      mixer.mix(out, b * FRAMES * 2, FRAMES, bpm);
    }
    return out;
  }
  const burst = (b: number) => (b < 4 ? Float32Array.from({ length: FRAMES * 2 }, (_, i) => Math.sin(i * 0.3) * 0.5) : null);
  const energy = (a: Float32Array, from: number, to: number) => a.slice(from, to).reduce((s, v) => s + v * v, 0);

  it('passes a channel without effects through unchanged', () => {
    const m = new FxMixer(SR);
    m.setChannels([
      [0, { reverb: 1, delay: 0, delayBeats: 0.75, filters: [] }],
      [1, { reverb: 0, delay: 0, delayBeats: 0.75, filters: [] }],
    ]);
    expect(m.active).toBe(true);
    const src = Float32Array.from({ length: FRAMES * 2 }, (_, i) => (i % 7) / 10);
    const out = run(m, 1, (ch) => (ch === 1 ? src : null));
    expect(Array.from(out)).toEqual(Array.from(src));
  });

  it('adds a reverb tail after the sound stops, only on channels with a send', () => {
    const tail = (reverb: number) => {
      const m = new FxMixer(SR);
      m.setChannels([[0, { reverb, delay: 0, delayBeats: 0.75, filters: [] }]]);
      const out = run(m, 400, (ch, b) => (ch === 0 ? burst(b) : null));
      return energy(out, 40 * FRAMES * 2, 400 * FRAMES * 2);
    };
    expect(tail(0)).toBe(0);
    expect(tail(0.5)).toBeGreaterThan(1e-4);
    expect(tail(1)).toBeGreaterThan(tail(0.5) * 3);
  });

  it('repeats a sound after the delay time, synced to the tempo', () => {
    const m = new FxMixer(SR);
    m.setChannels([[0, { reverb: 0, delay: 1, delayBeats: 0.5, filters: [] }]]);
    // An 8th note at 120 bpm is 0.25 s.
    const out = run(m, 400, (ch, b) => (ch === 0 && b === 0 ? Float32Array.from({ length: FRAMES * 2 }, () => 0.5) : null));
    const at = (sec: number) => Math.round(sec * SR) * 2;
    expect(energy(out, at(0.1), at(0.24))).toBe(0);
    expect(energy(out, at(0.25), at(0.25) + FRAMES * 2)).toBeGreaterThan(1);
  });

  it('maps each track to its MIDI channels with defaults filled in', () => {
    const list = channelEffects([
      { kind: 'guitar', reverb: 0.5, delay: 0.3, delayTime: '4' },
      { kind: 'bass' },
      { kind: 'drums', reverb: 0 },
    ]);
    expect(list).toEqual([
      [0, { reverb: 0.5, delay: 0.3, delayBeats: 1, filters: [] }],
      [1, { reverb: 0.5, delay: 0.3, delayBeats: 1, filters: [] }],
      [2, { reverb: 0.25, delay: 0, delayBeats: 0.75, filters: [] }],
      [3, { reverb: 0.25, delay: 0, delayBeats: 0.75, filters: [] }],
      [9, { reverb: 0, delay: 0, delayBeats: 0.75, filters: [] }],
    ]);
  });

  it('has a dotted quarter delay of one and a half beats', () => {
    expect(DELAY_TIMES.map((d) => d.value)).toContain('4.');
    expect(trackEffects({ delayTime: '4.' }).delayBeats).toBe(1.5);
    expect(trackEffects({ delayTime: '8t' }).delayBeats).toBeCloseTo(1 / 3);
  });

  const sine = (hz: number, frames = SR) => {
    const buf = new Float32Array(frames * 2);
    for (let i = 0; i < frames; i++) buf[i * 2] = buf[i * 2 + 1] = Math.sin((2 * Math.PI * hz * i) / SR) * 0.25;
    return buf;
  };
  const gainDb = (filters: ConstructorParameters<typeof FilterChain>[0], hz: number) => {
    const buf = sine(hz);
    const before = energy(buf, SR, SR * 2);
    new FilterChain(filters, SR).process(buf, SR);
    return 10 * Math.log10(energy(buf, SR, SR * 2) / before);
  };

  it('boosts and cuts with the EQ filters', () => {
    const peak = [{ type: 'peaking' as const, freq: 1000, gain: 6, q: 0.9 }];
    expect(gainDb(peak, 1000)).toBeCloseTo(6, 0);
    expect(Math.abs(gainDb(peak, 60))).toBeLessThan(0.5);
    const low = [{ type: 'lowshelf' as const, freq: 200, gain: -6, q: 0.707 }];
    expect(gainDb(low, 50)).toBeCloseTo(-6, 0);
    expect(Math.abs(gainDb(low, 5000))).toBeLessThan(0.3);
    const lp = [{ type: 'lowpass' as const, freq: 7000, gain: 0, q: 0.6 }];
    expect(gainDb(lp, 16000)).toBeLessThan(-12);
    expect(Math.abs(gainDb(lp, 500))).toBeLessThan(0.3);
  });

  it('builds a track filter list from its sound voicing and EQ', () => {
    expect(trackFilters({ kind: 'guitar', program: 27 })).toEqual(SOUND_VOICING[27]);
    expect(trackFilters({ kind: 'guitar', program: 29, eq: { low: 0, mid: 0, high: 0 } })).toEqual([]);
    expect(trackFilters({ kind: 'bass', program: 33, eq: { low: 3, mid: 0, high: -4 } })).toEqual([
      { type: 'lowshelf', freq: 200, gain: 3, q: 0.707 },
      { type: 'highshelf', freq: 3000, gain: -4, q: 0.707 },
    ]);
    expect(trackFilters({ kind: 'drums', program: 27 })).toEqual([]);
  });

  it('makes the clean guitar softer above a few kHz but keeps its body', () => {
    const v = SOUND_VOICING[27];
    expect(Math.abs(gainDb(v, 300))).toBeLessThan(0.5);
    expect(gainDb(v, 5000)).toBeLessThan(-3);
    expect(gainDb(v, 16000)).toBeLessThan(-30);
  });

  it('applies a channel EQ in the mixer even without reverb or delay', () => {
    const m = new FxMixer(SR);
    m.setChannels([[0, { reverb: 0, delay: 0, delayBeats: 0.75, filters: [{ type: 'peaking', freq: 1000, gain: 6, q: 0.9 }] }]]);
    expect(m.active).toBe(true);
    const src = sine(1000, FRAMES * 200);
    const out = run(m, 200, (ch, b) => (ch === 0 ? src.slice(b * FRAMES * 2, (b + 1) * FRAMES * 2) : null));
    const ratio = energy(out, FRAMES * 100, FRAMES * 400) / energy(src, FRAMES * 100, FRAMES * 400);
    expect(10 * Math.log10(ratio)).toBeCloseTo(6, 0);
  });

  it('uses the same channels as the playback score', () => {
    const song = newSong([{ kind: 'guitar' }, { kind: 'guitar' }, { kind: 'bass' }, { kind: 'drums' }, { kind: 'guitar' }, { kind: 'guitar' }], 1);
    const { score } = toAlphaTab(song, new Settings());
    const fromScore = score.tracks.map((t) => [t.playbackInfo.primaryChannel, t.playbackInfo.secondaryChannel]);
    expect(trackChannels(song.tracks).map((c) => [c.primary, c.secondary])).toEqual(fromScore);
    expect(fromScore.flat().filter((c) => c === 9).length).toBe(2); // only the drums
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
