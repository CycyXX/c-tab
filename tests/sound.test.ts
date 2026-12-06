import { describe, expect, it } from 'vitest';
import { Settings, midi } from '@coderline/alphatab';
import { VIBRATO_HZ, setVibratoSpeed, toAlphaTab, trackChannels } from '../src/renderer/src/engine/toAlphaTab';
import { letRingMidi } from '../src/renderer/src/engine/letRing';
import { HUMANIZE, barSpans, humanizeMidi } from '../src/renderer/src/engine/humanize';
import { FilterChain, FxMixer } from '../src/renderer/src/engine/fx/dsp';
import { SOUND_VOICING, channelEffects, trackFilters } from '../src/renderer/src/engine/fx/bridge';
import { DELAY_TIMES, letsRing, trackEffects } from '../src/renderer/src/model/instruments';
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

describe('let ring', () => {
  // Strings: 0 = high E … 5 = low E. 8th notes are 480 ticks.
  function arpeggio(): Song {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 2);
    const e = (string: number, fret: number, extra = {}) => ({ duration: 8 as const, notes: [{ string, fret, ...extra }] });
    song.tracks[0].bars[0].voices[0].beats = [
      e(4, 3), //    0: C on the A string
      e(3, 2), //  480
      e(2, 0), //  960: open G
      e(1, 1), // 1440
      e(4, 3), // 1920: A string again
      e(1, 10), // 2400: the hand moves up the neck
      { duration: 8, notes: [] }, // 2880: rest
      e(0, 0, { palmMute: true }), // 3360
    ];
    song.tracks[0].bars[1].voices[0].beats = [
      { duration: 2, notes: [{ string: 5, fret: 3 }, { string: 4, fret: 2 }, { string: 3, fret: 0 }] },
      { duration: 2, notes: [{ string: 0, fret: 5, bend: { kind: 'bend', points: [{ offset: 0, value: 0 }, { offset: 30, value: 4 }] } }] },
    ];
    return song;
  }

  it('rings each note until its string is played again, the hand moves, or a rest', () => {
    const { file, score, spans, notes } = generate(arpeggio());
    letRingMidi(file, score, spans, new Set([0]));
    const ends = notes.filter((n) => n.tick < 3840).map((n) => [n.tick, n.off]);
    // Read the new note-off ticks back from the file.
    const offs = new Map<midi.NoteOnEvent, number>();
    const open = new Map<number, midi.NoteOnEvent[]>();
    for (const ev of file.tracks[0].events) {
      if (ev.type === midi.MidiEventType.NoteOn) {
        const on = ev as midi.NoteOnEvent;
        open.set(on.channel * 128 + on.noteKey, [...(open.get(on.channel * 128 + on.noteKey) ?? []), on]);
      } else if (ev.type === midi.MidiEventType.NoteOff) {
        const off = ev as midi.NoteOffEvent;
        const on = open.get(off.channel * 128 + off.noteKey)?.shift();
        if (on) offs.set(on, off.tick);
      }
    }
    const after = notes.filter((n) => n.tick < 3840).map((n) => [n.tick, offs.get(n.on)]);
    expect(ends.map(([t]) => t)).toEqual([0, 480, 960, 1440, 1920, 2400, 3360]);
    expect(after).toEqual([
      [0, 1920], // same string again
      [480, 2400], // fretted, and the hand moves to fret 10
      [960, 2880], // open string: rings until the rest
      [1440, 2400], // same string
      [1920, 2400], // hand moves
      [2400, 2880], // rest (its written length anyway)
      [3360, ends[6][1]], // palm mute keeps its (already shortened) length
    ]);
    const ticks = file.tracks[0].events.map((ev) => ev.tick);
    expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
  });

  it('stops ringing notes at a strummed chord and leaves bent notes alone', () => {
    const song = arpeggio();
    song.tracks[0].bars[0].voices[0].beats[6] = { duration: 8, notes: [{ string: 3, fret: 4 }] }; // no rest
    const { file, score, spans, notes } = generate(song);
    const bent = notes.find((n) => n.tick === 3840 + 1920)!;
    letRingMidi(file, score, spans, new Set([0]));
    const openG = notes.find((n) => n.tick === 960)!;
    const offTick = (n: { on: midi.NoteOnEvent }) => {
      let open = 0;
      for (const ev of file.tracks[0].events) {
        if (ev.type === midi.MidiEventType.NoteOn && (ev as midi.NoteOnEvent).noteKey === n.on.noteKey && (ev as midi.NoteOnEvent).channel === n.on.channel) {
          if (ev === n.on) open = 1;
        } else if (open && ev.type === midi.MidiEventType.NoteOff && (ev as midi.NoteOffEvent).noteKey === n.on.noteKey && (ev as midi.NoteOffEvent).channel === n.on.channel) return ev.tick;
      }
      return -1;
    };
    expect(offTick(openG)).toBe(3840); // the chord in bar 2
    expect(offTick(bent)).toBe(bent.off);
  });

  it('leaves tracks that do not ring unchanged', () => {
    const { file, score, spans, notes } = generate(arpeggio());
    const before = file.tracks[0].events.map((ev) => ev.tick);
    letRingMidi(file, score, spans, new Set());
    expect(file.tracks[0].events.map((ev) => ev.tick)).toEqual(before);
    expect(notes.length).toBeGreaterThan(0);
  });

  it('rings on clean and acoustic sounds by default, not on distortion or bass', () => {
    expect(letsRing({ kind: 'guitar', program: 27 })).toBe(true);
    expect(letsRing({ kind: 'guitar', program: 25 })).toBe(true);
    expect(letsRing({ kind: 'guitar', program: 30 })).toBe(false);
    expect(letsRing({ kind: 'guitar', program: 30, ringOut: true })).toBe(true);
    expect(letsRing({ kind: 'guitar', program: 27, ringOut: false })).toBe(false);
    expect(letsRing({ kind: 'bass', program: 33 })).toBe(false);
    expect(letsRing({ kind: 'drums', program: 0, ringOut: true })).toBe(false);
  });
});

describe('vibrato speed', () => {
  it('keeps the same vibrato rate at any tempo', () => {
    const s = new Settings();
    setVibratoSpeed(s, 120);
    const at120 = s.player.vibrato.noteSlightLength;
    setVibratoSpeed(s, 60);
    // Half the ticks per second at 60 bpm, so half the ticks per cycle.
    expect(s.player.vibrato.noteSlightLength).toBe(Math.round(at120 / 2));
    // Ticks per second at 120 bpm: 1920.
    expect(1920 / at120).toBeCloseTo(VIBRATO_HZ.slight, 1);
  });

  it('is set from the song tempo when the score is converted', () => {
    const song = newSong([{ kind: 'guitar' }], 1);
    song.tempo = 90;
    const settings = new Settings();
    toAlphaTab(song, settings);
    expect(settings.player.vibrato.noteWideLength).toBe(Math.round(1440 / VIBRATO_HZ.wide));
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
    const highs = { type: 'highshelf', freq: 3000, gain: -12, q: 0.707 };
    expect(list).toEqual([
      [0, { reverb: 0.5, delay: 0.3, delayBeats: 1, filters: [highs] }],
      [1, { reverb: 0.5, delay: 0.3, delayBeats: 1, filters: [highs] }],
      [2, { reverb: 0.25, delay: 0, delayBeats: 0.75, filters: [highs] }],
      [3, { reverb: 0.25, delay: 0, delayBeats: 0.75, filters: [highs] }],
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

  it('builds a track filter list from its sound voicing and EQ, highs 12 dB down at 0 dB', () => {
    const highs = (gain: number) => ({ type: 'highshelf', freq: 3000, gain, q: 0.707 });
    expect(trackFilters({ kind: 'guitar', program: 27 })).toEqual([...SOUND_VOICING[27], highs(-12)]);
    expect(trackFilters({ kind: 'guitar', program: 29, eq: { low: 0, mid: 0, high: 0 } })).toEqual([highs(-12)]);
    // +12 on the slider gives the sound bank's raw highs: no shelf at all.
    expect(trackFilters({ kind: 'guitar', program: 29, eq: { low: 0, mid: 0, high: 12 } })).toEqual([]);
    expect(trackFilters({ kind: 'bass', program: 33, eq: { low: 3, mid: 0, high: -4 } })).toEqual([
      { type: 'lowshelf', freq: 200, gain: 3, q: 0.707 },
      highs(-16),
    ]);
    // Drums keep their highs (cymbals) and get no voicing.
    expect(trackFilters({ kind: 'drums', program: 27 })).toEqual([]);
    expect(trackFilters({ kind: 'drums', eq: { low: 0, mid: 0, high: -3 } })).toEqual([highs(-3)]);
  });

  it('cuts the highs of a guitar by about 12 dB with the EQ at 0', () => {
    const f = trackFilters({ kind: 'guitar', program: 29 });
    expect(gainDb(f, 10000)).toBeCloseTo(-12, 0);
    expect(Math.abs(gainDb(f, 150))).toBeLessThan(0.5);
  });

  it('doubles a track: the right side becomes a drifting copy 18–26 ms late, the left stays', () => {
    const m = new FxMixer(SR);
    m.setChannels([[0, { reverb: 0, delay: 0, delayBeats: 0.75, filters: [], double: 1, seed: 0 }]]);
    expect(m.active).toBe(true);
    // A click in block 0, then silence on the channel (no voices).
    const click = Float32Array.from({ length: FRAMES * 2 }, (_, i) => (i < 2 ? 1 : 0));
    const out = run(m, 40, (ch, b) => (ch === 0 && b === 0 ? click : null));
    const left = Array.from(out.filter((_, i) => i % 2 === 0));
    const right = Array.from(out.filter((_, i) => i % 2 === 1));
    expect(left[0]).toBe(1);
    expect(left.slice(1).every((v) => v === 0)).toBe(true);
    expect(right[0]).toBe(0);
    // The copy arrives after the channel fell silent: the tail is played out.
    const peak = right.reduce((best, v, i) => (v > right[best] ? i : best), 0);
    expect(peak / SR).toBeGreaterThan(0.018);
    expect(peak / SR).toBeLessThan(0.026);
    expect(right.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 2);
  });

  it('keeps both channels of a doubled track on the same drift', () => {
    const list = channelEffects([{ kind: 'guitar', double: 0.8 }, { kind: 'drums', double: 1 }]);
    expect(list.map(([ch, f]) => [ch, f.double, f.seed])).toEqual([
      [0, 0.8, 0],
      [1, 0.8, 0],
      [9, undefined, undefined],
    ]);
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

  it('drives a channel through the amp: distorted, about as loud, and quiet when silent', () => {
    const amp = (drive: number, amplitude = 0.25) => {
      const m = new FxMixer(SR);
      m.setChannels([[0, { reverb: 0, delay: 0, delayBeats: 0.75, filters: [], drive }]]);
      expect(m.active).toBe(drive > 0);
      const src = sine(220, SR / 2).map((v) => (v / 0.25) * amplitude);
      const out = run(m, SR / 2 / FRAMES, (ch, b) => (ch === 0 ? src.slice(b * FRAMES * 2, (b + 1) * FRAMES * 2) : null));
      return { src, out };
    };
    const rms = (a: Float32Array) => Math.sqrt(energy(a, SR / 4, SR) / (SR * 0.75));
    for (const d of [0.2, 0.6, 1]) {
      const { src, out } = amp(d);
      expect(out.every(Number.isFinite)).toBe(true);
      const db = 20 * Math.log10(rms(out) / rms(src));
      expect(Math.abs(db)).toBeLessThan(6);
    }
    // More drive, more distortion: the share of the sound that is not the 220 Hz sine.
    const distortion = (a: Float32Array) => {
      let re = 0;
      let im = 0;
      let total = 0;
      for (let i = SR / 8; i < SR / 2; i++) {
        const v = a[i * 2];
        re += v * Math.cos((2 * Math.PI * 220 * i) / SR);
        im += v * Math.sin((2 * Math.PI * 220 * i) / SR);
        total += v * v;
      }
      const fundamental = (2 * (re * re + im * im)) / (SR / 2 - SR / 8);
      return 1 - fundamental / total;
    };
    const light = distortion(amp(0.2).out);
    const heavy = distortion(amp(1).out);
    expect(distortion(amp(0.2).src)).toBeLessThan(0.01);
    // (A square wave, fully clipped, has 19 % of its energy in harmonics; the cabinet takes some.)
    expect(light).toBeGreaterThan(0.002);
    expect(heavy).toBeGreaterThan(light * 3);
    expect(heavy).toBeGreaterThan(0.08);
    // Quiet notes are not lifted to full level, and silence stays silent (no hum or DC).
    const soft = amp(0.6, 0.02);
    expect(rms(soft.out)).toBeLessThan(rms(amp(0.6).out));
    const m = new FxMixer(SR);
    m.setChannels([[0, { reverb: 0, delay: 0, delayBeats: 0.75, filters: [], drive: 1 }]]);
    const silent = run(m, 50, (ch) => (ch === 0 ? new Float32Array(FRAMES * 2) : null));
    expect(Math.max(...Array.from(silent).map(Math.abs))).toBeLessThan(1e-6);
  });

  it('sends the drive of guitar and bass tracks, not drums', () => {
    const list = channelEffects([{ kind: 'guitar', drive: 0.7 }, { kind: 'drums', drive: 0.7 }]);
    expect(list[0][1].drive).toBe(0.7);
    expect(list.find(([ch]) => ch === 9)![1].drive).toBeUndefined();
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

describe('batch 2 regressions', () => {
  const SR = 44100;
  const FRAMES = 64;

  it('fits a MIDI file into 16 channels with many tracks, keeping 9 for drums', () => {
    const kinds = [...Array.from({ length: 9 }, () => ({ kind: 'guitar' as const })), { kind: 'drums' as const }];
    const file = trackChannels(kinds, true);
    const melodic = file.slice(0, 9).map((c) => c.primary);
    expect(new Set(melodic).size).toBe(9); // no two tracks share a channel
    expect(file.flatMap((c) => [c.primary, c.secondary]).every((c) => c >= 0 && c <= 15)).toBe(true);
    expect(melodic).not.toContain(9);
    expect(file[9]).toEqual({ primary: 9, secondary: 9 });
    // Up to 7 tracks still get their second channel for bends.
    const seven = trackChannels(Array.from({ length: 7 }, () => ({ kind: 'guitar' as const })), true);
    expect(new Set(seven.flatMap((c) => [c.primary, c.secondary])).size).toBe(14);
  });

  it('keeps the trill fret when the track has a capo', () => {
    const song = newSong([{ kind: 'guitar', strings: 6 }], 1);
    song.tracks[0].capo = 2;
    song.tracks[0].bars[0].voices[0].beats = [{ duration: 4, notes: [{ string: 1, fret: 3, trill: 5 }] }];
    const { score } = toAlphaTab(song, new Settings());
    expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].trillFret).toBe(5);
  });

  it('builds stable filters from broken EQ values', () => {
    for (const spec of [
      { type: 'highshelf' as const, freq: Number.NaN, gain: Number.NaN, q: Number.NaN },
      { type: 'peaking' as const, freq: -100, gain: 1e9, q: 0 },
    ]) {
      const buf = Float32Array.from({ length: 512 }, (_, i) => Math.sin(i * 0.1));
      new FilterChain([spec], SR).process(buf, 256);
      expect(buf.every(Number.isFinite)).toBe(true);
    }
  });

  it('plays the delay at the tempo the song is heard at', () => {
    const echoAt = (speed: number) => {
      const m = new FxMixer(SR);
      m.speed = speed;
      m.setChannels([[0, { reverb: 0, delay: 1, delayBeats: 0.5, filters: [] }]]);
      const out = new Float32Array(1000 * FRAMES * 2);
      for (let b = 0; b < 1000; b++) {
        if (b === 0) m.target(0, FRAMES).fill(0.5);
        m.mix(out, b * FRAMES * 2, FRAMES, 120);
      }
      return out.findIndex((v, i) => i > FRAMES * 2 && v !== 0) / 2 / SR;
    };
    expect(echoAt(1)).toBeCloseTo(0.25, 2);
    expect(echoAt(0.5)).toBeCloseTo(0.5, 2);
  });

  it('clears echoes and reverb tails on reset', () => {
    const m = new FxMixer(SR);
    m.setChannels([[0, { reverb: 1, delay: 1, delayBeats: 0.5, filters: [] }]]);
    const out = new Float32Array(200 * FRAMES * 2);
    for (let b = 0; b < 4; b++) {
      m.target(0, FRAMES).fill(0.5);
      m.mix(out, b * FRAMES * 2, FRAMES, 120);
    }
    m.reset();
    for (let b = 4; b < 200; b++) m.mix(out, b * FRAMES * 2, FRAMES, 120);
    expect(out.slice(4 * FRAMES * 2).every((v) => v === 0)).toBe(true);
  });

  it('doubles with one copy on the right at any amount, not the original plus a copy', () => {
    const m = new FxMixer(SR);
    m.setChannels([[0, { reverb: 0, delay: 0, delayBeats: 0.75, filters: [], double: 0.5, seed: 0 }]]);
    const out = new Float32Array(40 * FRAMES * 2);
    for (let b = 0; b < 40; b++) {
      if (b === 0) m.target(0, FRAMES).set(Float32Array.from({ length: FRAMES * 2 }, (_, i) => (i < 2 ? 1 : 0)));
      m.mix(out, b * FRAMES * 2, FRAMES, 120);
    }
    const right = Array.from(out.filter((_, i) => i % 2 === 1));
    const peaks = right.filter((v) => Math.abs(v) > 0.2).length;
    expect(right[0]).toBeLessThan(0.2); // the dry click is not on the right side
    expect(peaks).toBeGreaterThan(0);
    expect(peaks).toBeLessThanOrEqual(2); // one (interpolated) copy
    const at = right.findIndex((v) => Math.abs(v) > 0.2) / SR;
    expect(at).toBeGreaterThan(0.008); // about half the full 22 ms
    expect(at).toBeLessThan(0.014);
  });
});
