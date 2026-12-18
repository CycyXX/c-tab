/**
 * The C-Tab song model. This is the single source of truth: it is what gets saved
 * (.ctab is this structure as JSON), what undo/redo patches, and what the alphaTab
 * bridge converts for rendering and playback.
 *
 * Conventions
 * - Strings are indexed from 0 = the highest-pitched string (top line of the tab).
 * - Track.tuning lists MIDI pitches in the same order (highest string first).
 * - Every Track has exactly one Bar per MasterBar.
 * - A beat without notes is a rest. A voice without beats is an empty bar.
 */

export type DurationValue = 1 | 2 | 4 | 8 | 16 | 32 | 64;

export type SlideIn = 'below' | 'above';
export type SlideOut = 'shift' | 'legato' | 'down' | 'up';
export type HarmonicKind = 'natural' | 'artificial' | 'pinch' | 'tap' | 'semi' | 'feedback';
export type BendKind = 'bend' | 'bendRelease' | 'release' | 'prebend' | 'prebendBend' | 'prebendRelease' | 'hold';
export type Dynamic = 'ppp' | 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff' | 'fff';

export interface BendPoint {
  /** Position 0..60 across the note's duration. */
  offset: number;
  /** Pitch in quarter tones (4 = a whole tone, "full" bend). */
  value: number;
}

export interface Bend {
  kind: BendKind;
  points: BendPoint[];
}

export interface Note {
  /** String index (0 = highest). On drum tracks: the drum lane (Track.tuning holds the drum ids). */
  string: number;
  /** Fret number. Always 0 on drum tracks. */
  fret: number;
  tie?: boolean;
  /** Hammer-on / pull-off to the next note on the same string. */
  hammer?: boolean;
  slideIn?: SlideIn;
  slideOut?: SlideOut;
  bend?: Bend;
  vibrato?: 'slight' | 'wide';
  harmonic?: HarmonicKind;
  dead?: boolean;
  ghost?: boolean;
  accent?: 'normal' | 'heavy';
  staccato?: boolean;
  palmMute?: boolean;
  letRing?: boolean;
  /** Left-hand tap. */
  tap?: boolean;
  /** Trill to this fret. */
  trill?: number;
  /** Fretting-hand finger: 0 = thumb, 1 = index … 4 = little finger. */
  leftFinger?: LeftFinger;
  /** Picking-hand finger (classical guitar): p, i, m, a, c. */
  rightFinger?: RightFinger;
}

export type LeftFinger = 0 | 1 | 2 | 3 | 4;
export type RightFinger = 'p' | 'i' | 'm' | 'a' | 'c';

/** Rasgueado strokes, named as in Guitar Pro (see model/expression.ts). */
export type Rasgueado =
  | 'ii'
  | 'mi'
  | 'miiTriplet'
  | 'miiAnapaest'
  | 'pmpTriplet'
  | 'pmpAnapaest'
  | 'peiTriplet'
  | 'peiAnapaest'
  | 'paiTriplet'
  | 'paiAnapaest'
  | 'amiTriplet'
  | 'amiAnapaest'
  | 'ppp'
  | 'amii'
  | 'amip'
  | 'eami'
  | 'eamii'
  | 'peami';

/** Whammy bar on a beat: pitch over the beat's length (values below 0 dive down). */
export interface Whammy {
  /** offset 0..60 across the beat, value in quarter tones (-4 = a whole tone down). */
  points: BendPoint[];
}

export interface Beat {
  duration: DurationValue;
  dots?: 0 | 1 | 2;
  /** Tuplet as [notes, inSpaceOf], e.g. [3, 2] for a triplet. */
  tuplet?: [number, number];
  /**
   * Grace note: takes no time in the bar and is played just before the next beat
   * ('before') or on it, delaying the main note a little ('on').
   */
  grace?: 'before' | 'on';
  notes: Note[];
  text?: string;
  chord?: string;
  dynamics?: Dynamic;
  strum?: 'up' | 'down';
  pick?: 'up' | 'down';
  /** Right-hand technique on the whole beat. */
  technique?: 'tap' | 'slap' | 'pop';
  tremolo?: 8 | 16 | 32;
  fadeIn?: boolean;
  /** Hold sign over the beat (shown; playback keeps the written length). */
  fermata?: 'short' | 'medium' | 'long';
  /** Whammy bar dive, dip or pull-up on the beat's notes. */
  whammy?: Whammy;
  /**
   * Under a crescendo or decrescendo hairpin. A run of beats with the same value is one hairpin;
   * playback gets louder or softer over it, to the next dynamics marking.
   */
  hairpin?: 'cresc' | 'dim';
  /** Flamenco strumming pattern on the beat's chord. */
  rasgueado?: Rasgueado;
}

export interface Voice {
  beats: Beat[];
}

export interface Bar {
  /** voices[0] always exists; voices[1] is optional second voice. */
  voices: Voice[];
}

export interface MasterBar {
  num: number;
  den: number;
  /** Key signature: -7 (7 flats) .. 7 (7 sharps). */
  key: number;
  minor?: boolean;
  /** Tempo change (BPM, quarter note) at the start of this bar. */
  tempo?: number;
  repeatStart?: boolean;
  /** Total number of plays when this bar ends a repeat (2 = play twice). 0/undefined = no repeat. */
  repeatEnd?: number;
  /** Alternate ending numbers this bar belongs to, e.g. [1] or [2, 3]. */
  endings?: number[];
  section?: string;
  /**
   * Swing (shuffle): the second note of each pair of eighths or sixteenths is played late,
   * as a triplet ('8th', '16th': 2:1) or dotted ('dotted8th', 'dotted16th': 3:1). Like the
   * signatures it carries on to the bars after it until one sets another feel.
   */
  tripletFeel?: '8th' | '16th' | 'dotted8th' | 'dotted16th';
  doubleBar?: boolean;
  /** This bar starts a new line (page layout). Ignored on the first bar. */
  lineBreak?: boolean;
  /** This bar stays on the line of the bar before it (page layout), never with lineBreak. Ignored on the first bar. */
  noBreak?: boolean;
  /** Segno, coda, fine and the jumps (D.C., D.S. al Coda…); playback follows them. */
  directions?: Direction[];
  /** First bar only: a pickup, as long as its notes (shorter than the time signature). */
  pickup?: boolean;
  /**
   * With a tempo set on this bar: the tempo changes gradually from here to the next tempo
   * change (accel. or rit.), instead of jumping there.
   */
  tempoRamp?: boolean;
}

/** Jump targets and jumps, as in Guitar Pro. See model/directions.ts. */
export type Direction =
  | 'segno'
  | 'segnoSegno'
  | 'coda'
  | 'doubleCoda'
  | 'fine'
  | 'daCapo'
  | 'daCapoAlCoda'
  | 'daCapoAlDoubleCoda'
  | 'daCapoAlFine'
  | 'dalSegno'
  | 'dalSegnoAlCoda'
  | 'dalSegnoAlDoubleCoda'
  | 'dalSegnoAlFine'
  | 'dalSegnoSegno'
  | 'dalSegnoSegnoAlCoda'
  | 'dalSegnoSegnoAlDoubleCoda'
  | 'dalSegnoSegnoAlFine'
  | 'toCoda'
  | 'toDoubleCoda';

export type TrackKind = 'guitar' | 'bass' | 'drums';
export type StaffView = 'both' | 'tab' | 'score';

export interface Track {
  id: string;
  name: string;
  kind: TrackKind;
  /** MIDI pitches, highest string first. Drum tracks use one entry per drum lane. */
  tuning: number[];
  tuningName?: string;
  capo: number;
  /** General MIDI program (ignored for drums). */
  program: number;
  /** 0..1 */
  volume: number;
  /** -1 (left) .. 1 (right) */
  pan: number;
  mute: boolean;
  solo: boolean;
  /** Reverb send 0..1 (default 0.25). */
  reverb?: number;
  /** Delay level 0..1 (default 0). */
  delay?: number;
  /** Delay time as a note value (default dotted 8th). */
  delayTime?: DelayTime;
  /** Three-band EQ in dB (default flat). */
  eq?: TrackEq;
  /** Double-tracking 0..1: a second, slightly different take on the right (default 0). */
  double?: number;
  /** Amp drive 0..1: 0 = no amp (default), up to high gain distortion. */
  drive?: number;
  /** Notes ring until their string is played again (default: on for clean and acoustic sounds). */
  ringOut?: boolean;
  color: string;
  view: StaffView;
  /** Chord diagrams by chord name, for the beats' chord names (see model/chords.ts). */
  chords?: Record<string, ChordShape>;
  /** Lyrics, one entry per verse (see model/lyrics.ts). */
  lyrics?: LyricsVerse[];
  bars: Bar[];
}

/**
 * A verse of lyrics as typed: syllables go on the notes from `startBar` on. Words are
 * separated by spaces, syllables by "-" (Hel-lo); two spaces skip a note and "+" puts
 * several words on one note (Guitar Pro's rules).
 */
/** A chord diagram: one fret per string (index 0 = highest string, -1 = not played). */
export interface ChordShape {
  frets: number[];
  /** Fret shown at the top of the diagram (1 = the nut). */
  firstFret?: number;
}

export interface LyricsVerse {
  startBar: number;
  text: string;
}

/** Delay times as note values, synced to the tempo ('.' dotted, 't' triplet). */
export type DelayTime = '2' | '4.' | '4' | '4t' | '8.' | '8' | '8t' | '16';

/** Gains in dB, -12..12: low shelf (200 Hz), mid peak (1 kHz), high shelf (3 kHz). */
export interface TrackEq {
  low: number;
  mid: number;
  high: number;
}

export interface SongMeta {
  title: string;
  subtitle: string;
  artist: string;
  album: string;
  music: string;
  words: string;
  tabber: string;
  copyright: string;
  notes: string;
}

export interface ReferenceAudio {
  path: string;
  /** Position in the audio (ms) where bar 1 starts. */
  offsetMs: number;
  /** 0..1 */
  volume: number;
  /**
   * Where later bars start in the recording, so a recording whose tempo drifts stays in
   * step with the tab. Sorted by bar; bar is 0-based and > 0 (bar 1 is offsetMs).
   */
  syncPoints?: SyncPoint[];
}

export interface SyncPoint {
  bar: number;
  ms: number;
}

export interface Song {
  format: 'ctab';
  version: 1;
  meta: SongMeta;
  /** Initial tempo, BPM. */
  tempo: number;
  masterBars: MasterBar[];
  tracks: Track[];
  reference?: ReferenceAudio;
}
