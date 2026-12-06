import { DRUM_LANES, TRACK_COLORS, defaultProgram } from './instruments';
import { defaultTuning } from './tunings';
import type { Bar, DelayTime, MasterBar, Song, Track, TrackEq, TrackKind } from './types';

let idCounter = 0;
export function newId(): string {
  idCounter++;
  return `${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function emptyBar(): Bar {
  return { voices: [{ beats: [] }] };
}

export function newMasterBar(prev?: MasterBar): MasterBar {
  return { num: prev?.num ?? 4, den: prev?.den ?? 4, key: prev?.key ?? 0, minor: prev?.minor };
}

export interface NewTrackOptions {
  kind: TrackKind;
  strings?: number;
  name?: string;
  tuning?: number[];
  tuningName?: string;
  program?: number;
  color?: string;
  reverb?: number;
  delay?: number;
  delayTime?: DelayTime;
  eq?: TrackEq;
  double?: number;
  drive?: number;
  ringOut?: boolean;
}

export function newTrack(opts: NewTrackOptions, barCount: number, index = 0): Track {
  const kind = opts.kind;
  let tuning: number[];
  let tuningName: string | undefined;
  if (kind === 'drums') {
    tuning = DRUM_LANES.map((l) => l.id);
    tuningName = 'Drum Kit';
  } else if (opts.tuning) {
    tuning = [...opts.tuning];
    tuningName = opts.tuningName;
  } else {
    const t = defaultTuning(kind, opts.strings ?? (kind === 'bass' ? 4 : 6));
    tuning = t.pitches;
    tuningName = t.name;
  }
  const program = opts.program ?? defaultProgram(kind);
  const defaultName = kind === 'bass' ? 'Bass' : kind === 'drums' ? 'Drums' : 'Guitar';
  return {
    id: newId(),
    name: opts.name ?? defaultName,
    kind,
    tuning,
    tuningName,
    capo: 0,
    program,
    volume: 0.8,
    pan: 0,
    mute: false,
    solo: false,
    color: opts.color ?? TRACK_COLORS[index % TRACK_COLORS.length],
    view: kind === 'drums' ? 'score' : 'both',
    ...(opts.reverb !== undefined ? { reverb: opts.reverb } : {}),
    ...(opts.delay !== undefined ? { delay: opts.delay } : {}),
    ...(opts.delayTime !== undefined ? { delayTime: opts.delayTime } : {}),
    ...(opts.eq !== undefined ? { eq: { ...opts.eq } } : {}),
    ...(opts.double ? { double: opts.double } : {}),
    ...(opts.drive ? { drive: opts.drive } : {}),
    ...(opts.ringOut !== undefined ? { ringOut: opts.ringOut } : {}),
    bars: Array.from({ length: barCount }, emptyBar),
  };
}

export function emptyMeta() {
  return {
    title: 'Untitled',
    subtitle: '',
    artist: '',
    album: '',
    music: '',
    words: '',
    tabber: '',
    copyright: '',
    notes: '',
  };
}

export function newSong(tracks: NewTrackOptions[] = [{ kind: 'guitar', strings: 6 }], barCount = 4): Song {
  return {
    format: 'ctab',
    version: 1,
    meta: emptyMeta(),
    tempo: 120,
    masterBars: Array.from({ length: barCount }, () => newMasterBar()),
    tracks: tracks.map((t, i) => newTrack(t, barCount, i)),
  };
}
