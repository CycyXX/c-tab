import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { Settings, midi, synth } from '@coderline/alphatab';
import { newSong } from '../src/renderer/src/model/factory';
import { toAlphaTab } from '../src/renderer/src/engine/toAlphaTab';

const BANK = 'src/renderer/public/sounds/MuseScore_General.sf3';

const stub = () => ({ on: () => () => undefined, off: () => undefined, trigger: () => undefined });
const output = { sampleRate: 44100, ready: stub(), samplesPlayed: stub(), sampleRequest: stub(), open() {}, play() {}, pause() {}, destroy() {}, addSamples() {}, resetSamples() {}, activate() {} };

interface Synth {
  _metronomeChannel: number;
  _voices: { playingPreset: number; playingKey: number; playingChannel: number }[];
  channelNoteOn(channel: number, key: number, velocity: number): void;
  setupMetronomeChannel(channel: number, volume: number): void;
  loadPresets(bank: unknown, programs: Set<number>, keys: Set<number>, append: boolean): void;
  synthesize(buffer: Float32Array, pos: number, count: number): unknown;
}
type AlphaSynth = { synthesizer: Synth; sequencer: object; loadedSoundFonts: unknown[]; loadSoundFont(d: Uint8Array, append: boolean): void; loadMidiFile(f: midi.MidiFile): void };

describe('metronome sound', () => {
  it('plays claves instead of the click, on the metronome channel only', async () => {
    // The worker module expects a worker's global scope.
    (globalThis as unknown as { self: unknown }).self ??= globalThis;
    const { patchMetronomeSound, CLAVES, METRONOME_CLICK } = await import('../src/renderer/src/engine/fx/worker');
    const probe = new synth.AlphaSynth(output as unknown as synth.ISynthOutput, 500) as unknown as AlphaSynth;
    // This test file has alphaTab to itself: patch the real classes, as the worker does.
    expect(patchMetronomeSound(Object.getPrototypeOf(probe.synthesizer), Object.getPrototypeOf(probe.sequencer))).toBe(true);

    if (!existsSync(BANK)) return; // the bank is downloaded by npm install
    const s = new synth.AlphaSynth(output as unknown as synth.ISynthOutput, 500) as unknown as AlphaSynth;
    s.loadSoundFont(new Uint8Array(readFileSync(BANK)), false);
    // A song without claves: the sequencer still has their samples loaded.
    const { score } = toAlphaTab(newSong([{ kind: 'guitar', strings: 6 }], 1), new Settings());
    const file = new midi.MidiFile();
    new midi.MidiFileGenerator(score, new Settings(), new midi.AlphaSynthMidiFileHandler(file)).generate();
    s.loadMidiFile(file);

    // The sequencer asks for the claves along with the song's drums and the click.
    const seq = s.sequencer as { instrumentPrograms: Set<number>; percussionKeys: Set<number> };
    expect([...seq.percussionKeys]).toContain(CLAVES);
    // What alphaTab does once its audio output is ready (this test has none): load those sounds.
    const t = s.synthesizer;
    t.loadPresets(s.loadedSoundFonts[0], seq.instrumentPrograms, seq.percussionKeys, false);
    const channel = t._metronomeChannel;
    t.setupMetronomeChannel(channel, 1);
    // What alphaTab does for a metronome click.
    t.channelNoteOn(channel, METRONOME_CLICK, 95 / 127);
    const voices = t._voices.filter((v) => v.playingPreset !== -1 && v.playingChannel === channel);
    expect(voices.length).toBeGreaterThan(0);
    expect(voices.every((v) => v.playingKey === CLAVES)).toBe(true);
    let peak = 0;
    let bad = 0;
    for (let i = 0; i < 20; i++) {
      const buf = new Float32Array(2 * 512);
      t.synthesize(buf, 0, 512);
      for (const v of buf) {
        if (!Number.isFinite(v)) bad++;
        else peak = Math.max(peak, Math.abs(v));
      }
    }
    expect(bad).toBe(0);
    expect(peak).toBeGreaterThan(0.01);

    // A song's own note with the click's key, on another channel, stays what it is.
    t.channelNoteOn(0, METRONOME_CLICK, 0.5);
    expect(t._voices.some((v) => v.playingPreset !== -1 && v.playingChannel === 0 && v.playingKey === METRONOME_CLICK)).toBe(true);
  });
});
