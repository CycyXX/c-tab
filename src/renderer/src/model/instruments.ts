import type { TrackKind } from './types';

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
