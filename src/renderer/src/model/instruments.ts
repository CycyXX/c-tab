import type { DelayTime, Track, TrackEq, TrackKind } from './types';

export interface InstrumentPreset {
  program: number;
  name: string;
}

export const GUITAR_PROGRAMS: InstrumentPreset[] = [
  { program: 24, name: 'Nylon Guitar' },
  { program: 25, name: 'Steel Guitar' },
  { program: 26, name: 'Jazz Guitar' },
  { program: 27, name: 'Clean Guitar' },
  { program: 28, name: 'Muted Guitar' },
  { program: 29, name: 'Overdrive Guitar' },
  { program: 30, name: 'Distortion Guitar' },
  { program: 31, name: 'Guitar Harmonics' },
];

export const BASS_PROGRAMS: InstrumentPreset[] = [
  { program: 32, name: 'Acoustic Bass' },
  { program: 33, name: 'Finger Bass' },
  { program: 34, name: 'Pick Bass' },
  { program: 35, name: 'Fretless Bass' },
  { program: 36, name: 'Slap Bass 1' },
  { program: 37, name: 'Slap Bass 2' },
  { program: 38, name: 'Synth Bass 1' },
];

export function programsFor(kind: TrackKind): InstrumentPreset[] {
  return kind === 'bass' ? BASS_PROGRAMS : kind === 'guitar' ? GUITAR_PROGRAMS : [];
}

/** Sound of new tracks: Clean Guitar, Finger Bass. */
export const DEFAULT_GUITAR_PROGRAM = 27;
export const DEFAULT_BASS_PROGRAM = 33;

export function defaultProgram(kind: TrackKind): number {
  return kind === 'bass' ? DEFAULT_BASS_PROGRAM : kind === 'guitar' ? DEFAULT_GUITAR_PROGRAM : 0;
}

/** Delay times; `beats` in quarter notes. */
export const DELAY_TIMES: { value: DelayTime; name: string; beats: number }[] = [
  { value: '2', name: '1/2', beats: 2 },
  { value: '4.', name: 'dotted 1/4', beats: 1.5 },
  { value: '4', name: '1/4', beats: 1 },
  { value: '4t', name: '1/4 triplet', beats: 2 / 3 },
  { value: '8.', name: 'dotted 1/8', beats: 0.75 },
  { value: '8', name: '1/8', beats: 0.5 },
  { value: '8t', name: '1/8 triplet', beats: 1 / 3 },
  { value: '16', name: '1/16', beats: 0.25 },
];

export const DEFAULT_REVERB = 0.25;
export const DEFAULT_DELAY_TIME: DelayTime = '8.';
export const FLAT_EQ: TrackEq = { low: 0, mid: 0, high: 0 };
export const EQ_RANGE_DB = 12;

/** Sounds whose notes ring on by default (nylon, steel, jazz and clean guitar). */
export const RINGING_PROGRAMS = new Set([24, 25, 26, 27]);

export function ringsByDefault(kind: TrackKind, program: number): boolean {
  return kind === 'guitar' && RINGING_PROGRAMS.has(program);
}

/** Whether a track's notes ring until their string is played again. */
export function letsRing(t: Pick<Track, 'kind' | 'program' | 'ringOut'>): boolean {
  if (t.kind === 'drums') return false;
  return t.ringOut ?? ringsByDefault(t.kind, t.program);
}

/** A track's effect settings with defaults filled in. */
export function trackEffects(t: Pick<Track, 'reverb' | 'delay' | 'delayTime' | 'eq' | 'double' | 'drive'>) {
  const delayTime = t.delayTime ?? DEFAULT_DELAY_TIME;
  return {
    reverb: t.reverb ?? DEFAULT_REVERB,
    double: t.double ?? 0,
    drive: t.drive ?? 0,
    delay: t.delay ?? 0,
    delayTime,
    delayBeats: DELAY_TIMES.find((d) => d.value === delayTime)?.beats ?? 0.75,
    eq: { ...FLAT_EQ, ...t.eq },
  };
}

export interface DrumLane {
  /** alphaTab / Guitar Pro articulation id (mostly the General MIDI percussion key). */
  id: number;
  name: string;
  short: string;
}

/** Default drum lanes, top to bottom. On drum tracks, Track.tuning holds these ids. */
export const DRUM_LANES: DrumLane[] = [
  { id: 49, name: 'Crash', short: 'CR' },
  { id: 52, name: 'China', short: 'CH' },
  { id: 55, name: 'Splash', short: 'SP' },
  { id: 51, name: 'Ride', short: 'RD' },
  { id: 53, name: 'Ride Bell', short: 'RB' },
  { id: 46, name: 'Hi-Hat Open', short: 'HO' },
  { id: 42, name: 'Hi-Hat Closed', short: 'HH' },
  { id: 48, name: 'Tom High', short: 'T1' },
  { id: 47, name: 'Tom Mid', short: 'T2' },
  { id: 45, name: 'Tom Low', short: 'T3' },
  { id: 43, name: 'Floor Tom', short: 'FT' },
  { id: 38, name: 'Snare', short: 'SN' },
  { id: 37, name: 'Side Stick', short: 'SS' },
  { id: 36, name: 'Kick', short: 'BD' },
  { id: 44, name: 'Hi-Hat Pedal', short: 'HP' },
];

export function drumLaneName(id: number): string {
  return DRUM_LANES.find((l) => l.id === id)?.name ?? `Drum ${id}`;
}

export const TRACK_COLORS = ['#e8833a', '#4fa3e0', '#6cc070', '#d9576b', '#a77de0', '#e0c341', '#45c4b0', '#e070b8'];
