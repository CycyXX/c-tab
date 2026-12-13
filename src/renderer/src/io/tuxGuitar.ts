/**
 * Reads TuxGuitar's own .tg files into a plain structure (`TgSong`), which tuxGuitarScore.ts
 * turns into a C-Tab song. Two formats exist:
 *
 * - TuxGuitar 1.6 and later write a ZIP with `version.txt` ("TuxGuitar_file_format 2.0") and
 *   `content.xml`.
 * - TuxGuitar 1.1 to 1.5 wrote a binary stream (Java's DataOutputStream: big-endian numbers,
 *   strings as a length and UTF-16 characters), starting with "TuxGuitar File Format - 1.x".
 *
 * Times are counted in ticks of TG_QUARTER per quarter note, a number every tuplet TuxGuitar
 * knows divides evenly (it is the one TuxGuitar's XML files use for `preciseStart`).
 */
import { parseXml, type XmlNode } from './xml';
import { readZipEntry } from './zip';

export const TG_QUARTER = 2882880;

/** A count above this means the file is damaged. */
const MAX_COUNT = 100_000;

export interface TgDuration {
  /** 1 (whole) to 64. */
  value: number;
  dots: 0 | 1 | 2;
  /** A tuplet fits `enters` notes in the time of `times` (3:2 is a triplet). */
  enters: number;
  times: number;
}

export type TgFlag =
  | 'vibrato'
  | 'dead'
  | 'slide'
  | 'hammer'
  | 'ghost'
  | 'accent'
  | 'heavyAccent'
  | 'palmMute'
  | 'staccato'
  | 'tapping'
  | 'slapping'
  | 'popping'
  | 'fadeIn'
  | 'letRing';

export type TgHarmonicType = 'natural' | 'artificial' | 'tapped' | 'pinch' | 'semi';
export type TgTransition = 'none' | 'slide' | 'bend' | 'hammer';

/** A point of a bend or tremolo bar: position 0-12 over the note, value in TuxGuitar's units. */
export interface TgPoint {
  position: number;
  value: number;
}

export interface TgNote {
  /** 1 is the highest string. */
  string: number;
  fret: number;
  velocity: number;
  tie: boolean;
  flags: Set<TgFlag>;
  bend?: TgPoint[];
  tremoloBar?: TgPoint[];
  harmonic?: { type: TgHarmonicType; data: number };
  grace?: { fret: number; duration: number; transition: TgTransition; onBeat: boolean; dead: boolean };
  trill?: { fret: number; duration: number };
  /** The duration value (8, 16, 32) of the picking. */
  tremoloPicking?: number;
}

export interface TgVoice {
  duration: TgDuration;
  /** No notes: a rest. */
  notes: TgNote[];
}

export interface TgChord {
  name: string;
  firstFret: number;
  /** One per string, highest first; -1 for a string that is not played. */
  frets: number[];
}

export interface TgBeat {
  /** Ticks from the start of the bar. */
  start: number;
  /** TuxGuitar has two voices; null where one has nothing at this time. */
  voices: [TgVoice | null, TgVoice | null];
  stroke?: 'up' | 'down';
  pick?: 'up' | 'down';
  chord?: TgChord;
  text?: string;
}

export interface TgMeasure {
  clef: 'treble' | 'bass' | 'tenor' | 'alto';
  /** 0 = C, 1 to 7 sharps, 8 to 14 flats (1 to 7). */
  key: number;
  beats: TgBeat[];
}

export interface TgTrack {
  name: string;
  channelId: number;
  solo: boolean;
  mute: boolean;
  /** TuxGuitar's capo/transposition setting, -24 to 24. */
  offset: number;
  color: [number, number, number];
  /** Pitch of each string, highest first. */
  strings: number[];
  lyrics?: { from: number; text: string };
  measures: TgMeasure[];
}

export interface TgChannel {
  id: number;
  bank: number;
  program: number;
  volume: number;
  balance: number;
  params: Record<string, string>;
}

export interface TgHeader {
  numerator: number;
  denominator: number;
  /** Beats per minute, counted in quarter notes. */
  tempo: number;
  repeatOpen: boolean;
  /** How many more times the section is played; 0 for no repeat sign. */
  repeatClose: number;
  /** Bit n-1 set: the bar belongs to ending n. */
  alternatives: number;
  marker?: string;
  /** 0 none, 1 eighths, 2 sixteenths. */
  tripletFeel: 0 | 1 | 2;
  lineBreak: boolean;
}

export interface TgSong {
  name: string;
  artist: string;
  album: string;
  author: string;
  date: string;
  copyright: string;
  writer: string;
  transcriber: string;
  comments: string;
  channels: TgChannel[];
  headers: TgHeader[];
  tracks: TgTrack[];
}

/** The ticks a duration takes. */
export function durationTicks(d: TgDuration): number {
  const dots = d.dots === 1 ? 1.5 : d.dots === 2 ? 1.75 : 1;
  return Math.round(((TG_QUARTER * 4) / d.value) * dots * (d.times / d.enters));
}

/** The ticks in a bar. */
export function barTicks(h: Pick<TgHeader, 'numerator' | 'denominator'>): number {
  return Math.round((h.numerator * TG_QUARTER * 4) / h.denominator);
}

const damaged = () => new Error('The TuxGuitar file is damaged or incomplete.');

function checkCount(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > MAX_COUNT) throw damaged();
  return n;
}

/** Checks the values every reader needs to be sane, so the converter can rely on them. */
function checkSong(song: TgSong) {
  for (const h of song.headers) {
    if (!(h.numerator >= 1 && h.numerator <= 128) || ![1, 2, 4, 8, 16, 32, 64].includes(h.denominator)) throw damaged();
  }
  for (const t of song.tracks) {
    if (t.measures.length !== song.headers.length) throw damaged();
    if (t.strings.length > 32) throw damaged();
    for (const m of t.measures)
      for (const b of m.beats)
        for (const v of b.voices) if (v && ![1, 2, 4, 8, 16, 32, 64].includes(v.duration.value)) throw damaged();
  }
}

// ---- Entry point ----

/**
 * Reads a .tg file of either format. Things that were left out are described in `warnings`.
 * Throws an Error with a message for the user when the file cannot be read.
 */
export async function readTuxGuitar(data: Uint8Array, warnings: string[] = []): Promise<TgSong> {
  let song: TgSong;
  if (data[0] === 0x50 && data[1] === 0x4b) {
    const versionFile = await readZipEntry(data, 'version.txt');
    if (!versionFile) throw new Error('This is not a TuxGuitar file (it has no version.txt).');
    const [prefix, version = ''] = new TextDecoder().decode(versionFile).split(/\r?\n/)[0].trim().split(' ');
    if (prefix !== 'TuxGuitar_file_format') throw new Error('This is not a TuxGuitar file.');
    const [major, minor = 0] = version.split('.').map((x) => parseInt(x, 10));
    if (!(major >= 1)) throw damaged();
    if (major > 2) throw new Error(`This file was saved by a newer TuxGuitar (file format ${version}) than C-Tab can read.`);
    if (major < 2) throw new Error(`TuxGuitar file format ${version} is not supported. Open the file in TuxGuitar and save it again.`);
    if (minor > 0) warnings.push(`The file was saved by a newer TuxGuitar (file format ${version}); newer parts of it are missing.`);
    const content = await readZipEntry(data, 'content.xml');
    if (!content) throw new Error('The TuxGuitar file has no content.xml.');
    song = readTgXml(new TextDecoder().decode(content));
  } else {
    song = readTgBinary(data);
  }
  checkSong(song);
  return song;
}

// ---- Format 2.x (XML) ----

const child = (n: XmlNode, name: string) => n.children.find((c) => c.name === name);
const kids = (n: XmlNode | undefined, name: string) => (n ? n.children.filter((c) => c.name === name) : []);
const textOf = (n: XmlNode, name: string) => child(n, name)?.text ?? '';

function int(s: string | undefined, fallback?: number): number {
  if (s === undefined || s.trim() === '') {
    if (fallback === undefined) throw damaged();
    return fallback;
  }
  const v = Number(s.trim());
  if (!Number.isFinite(v)) throw damaged();
  return Math.trunc(v);
}
const attrInt = (n: XmlNode, name: string, fallback?: number) => int(n.attrs[name], fallback);

const XML_FLAGS: [string, TgFlag][] = [
  ['vibrato', 'vibrato'],
  ['deadNote', 'dead'],
  ['slide', 'slide'],
  ['hammer', 'hammer'],
  ['ghostNote', 'ghost'],
  ['accentuatedNote', 'accent'],
  ['heavyAccentuatedNote', 'heavyAccent'],
  ['palmMute', 'palmMute'],
  ['staccato', 'staccato'],
  ['tapping', 'tapping'],
  ['slapping', 'slapping'],
  ['popping', 'popping'],
  ['fadeIn', 'fadeIn'],
  ['letRing', 'letRing'],
];

const XML_HARMONICS: Record<string, TgHarmonicType> = {
  'N.H': 'natural',
  'A.H': 'artificial',
  'T.H': 'tapped',
  'P.H': 'pinch',
  'S.H': 'semi',
};

const GRACE_BY_CODE: Record<number, number> = { 1: 64, 2: 32, 3: 16 };

export function readTgXml(xml: string): TgSong {
  const root = parseXml(xml);
  const songNode = root.name === 'TuxGuitarFile' ? child(root, 'TGSong') : undefined;
  if (!songNode) throw new Error('This is not a TuxGuitar file (no TGSong in it).');
  const song: TgSong = {
    name: textOf(songNode, 'name'),
    artist: textOf(songNode, 'artist'),
    album: textOf(songNode, 'album'),
    author: textOf(songNode, 'author'),
    date: textOf(songNode, 'date'),
    copyright: textOf(songNode, 'copyright'),
    writer: textOf(songNode, 'writer'),
    transcriber: textOf(songNode, 'transcriber'),
    comments: textOf(songNode, 'comments'),
    channels: kids(songNode, 'TGChannel').map(xmlChannel),
    headers: [],
    tracks: [],
  };

  // A header leaves out what is the same as in the bar before it.
  let numerator = 4;
  let denominator = 4;
  let tempoValue = 120;
  let tempoBase = 4;
  let tempoDotted = false;
  for (const node of kids(songNode, 'TGMeasureHeader')) {
    const ts = child(node, 'timeSignature');
    if (ts) {
      numerator = attrInt(ts, 'numerator');
      denominator = attrInt(ts, 'denominator');
    }
    const tp = child(node, 'tempo');
    if (tp) {
      tempoValue = int(tp.text);
      tempoBase = attrInt(tp, 'base', 4);
      tempoDotted = tp.attrs.dotted === 'true';
    }
    let alternatives = 0;
    for (const a of kids(child(node, 'repeatAlternative'), 'alternative')) {
      const n = int(a.text);
      if (n >= 1 && n <= 8) alternatives |= 1 << (n - 1);
    }
    const feel = textOf(node, 'tripletFeel');
    const marker = child(node, 'marker');
    if (tempoBase < 1) throw damaged();
    song.headers.push({
      numerator,
      denominator,
      tempo: Math.max(1, Math.round(((tempoValue * 4) / tempoBase) * (tempoDotted ? 1.5 : 1))),
      repeatOpen: !!child(node, 'repeatOpen'),
      repeatClose: Math.max(0, int(textOf(node, 'repeatClose'), 0)),
      alternatives,
      marker: marker?.text || undefined,
      tripletFeel: feel === 'eighth' ? 1 : feel === 'sixteenth' ? 2 : 0,
      lineBreak: !!child(node, 'lineBreak'),
    });
  }

  // Where each bar starts, to turn the beats' absolute times into times within their bar.
  const barStarts: number[] = [];
  let at = TG_QUARTER;
  for (const h of song.headers) {
    barStarts.push(at);
    at += barTicks(h);
  }

  for (const node of kids(songNode, 'TGTrack')) song.tracks.push(xmlTrack(node, barStarts));
  return song;
}

function xmlChannel(node: XmlNode): TgChannel {
  const params: Record<string, string> = {};
  for (const p of kids(node, 'TGChannelParameter')) params[p.attrs.key ?? ''] = p.attrs.value ?? '';
  return {
    id: int(textOf(node, 'id')),
    bank: int(textOf(node, 'bank'), 0),
    program: int(textOf(node, 'program'), 0),
    volume: int(textOf(node, 'volume'), 127),
    balance: int(textOf(node, 'balance'), 64),
    params,
  };
}

function xmlTrack(node: XmlNode, barStarts: number[]): TgTrack {
  const color = child(node, 'color');
  const lyrics = child(node, 'TGLyric');
  const solo = textOf(node, 'soloMute');
  const track: TgTrack = {
    name: textOf(node, 'name'),
    channelId: int(textOf(node, 'channelId'), 0),
    solo: solo === 'solo',
    mute: solo === 'mute',
    offset: int(textOf(node, 'offset'), 0),
    color: color ? [attrInt(color, 'R', 0), attrInt(color, 'G', 0), attrInt(color, 'B', 0)] : [255, 0, 0],
    strings: kids(node, 'TGString').map((s) => int(s.text)),
    lyrics: lyrics && lyrics.text ? { from: attrInt(lyrics, 'from', 1), text: lyrics.text } : undefined,
    measures: [],
  };
  let clef: TgMeasure['clef'] = 'treble';
  let key = 0;
  for (const m of kids(node, 'TGMeasure')) {
    const c = textOf(m, 'clef');
    if (c === 'treble' || c === 'bass' || c === 'tenor' || c === 'alto') clef = c;
    if (child(m, 'keySignature')) key = int(textOf(m, 'keySignature'), 0);
    const barStart = barStarts[track.measures.length] ?? 0;
    track.measures.push({ clef, key, beats: kids(m, 'TGBeat').map((b) => xmlBeat(b, barStart)) });
  }
  return track;
}

function xmlBeat(node: XmlNode, barStart: number): TgBeat {
  const beat: TgBeat = {
    start: Math.max(0, int(textOf(node, 'preciseStart')) - barStart),
    voices: [null, null],
  };
  const stroke = child(node, 'stroke');
  if (stroke && stroke.attrs.direction !== 'none') beat.stroke = stroke.attrs.direction === 'up' ? 'up' : 'down';
  const pick = textOf(node, 'pickStroke');
  if (pick === 'up' || pick === 'down') beat.pick = pick;
  const chord = child(node, 'chord');
  if (chord) {
    beat.chord = {
      name: textOf(chord, 'name'),
      firstFret: int(textOf(chord, 'firstFret'), 1),
      frets: kids(chord, 'string').map((s) => int(s.text, -1)),
    };
  }
  const text = child(node, 'text');
  if (text?.text) beat.text = text.text;

  kids(node, 'voice')
    .slice(0, 2)
    .forEach((v, i) => {
      const dn = child(v, 'duration');
      if (!dn) throw damaged();
      const notes = xmlNotes(v);
      // A voice without notes is a rest only when it says so (empty="false"); otherwise it is not there.
      if (notes.length === 0 && v.attrs.empty !== 'false') return;
      const division = child(dn, 'divisionType');
      const dotted = dn.attrs.dotted;
      beat.voices[i] = {
        duration: {
          value: attrInt(dn, 'value'),
          dots: dotted === 'dotted' ? 1 : dotted === 'doubleDotted' ? 2 : 0,
          enters: division ? Math.max(1, attrInt(division, 'enters', 1)) : 1,
          times: division ? Math.max(1, attrInt(division, 'times', 1)) : 1,
        },
        notes,
      };
    });
  return beat;
}

function xmlNotes(voice: XmlNode): TgNote[] {
  const notes: TgNote[] = [];
  let velocity = 95;
  for (const n of kids(voice, 'note')) {
    // A note without a velocity plays like the one before it.
    velocity = attrInt(n, 'velocity', velocity);
    const note: TgNote = {
      string: attrInt(n, 'string'),
      fret: attrInt(n, 'value'),
      velocity,
      tie: n.attrs.tiedNote === 'true',
      flags: new Set(XML_FLAGS.filter(([tag]) => child(n, tag)).map(([, flag]) => flag)),
    };
    const bend = child(n, 'bend');
    if (bend) note.bend = xmlPoints(bend);
    const bar = child(n, 'tremoloBar');
    if (bar) note.tremoloBar = xmlPoints(bar);
    const harmonic = child(n, 'harmonic');
    if (harmonic) note.harmonic = { type: XML_HARMONICS[harmonic.attrs.type] ?? 'natural', data: attrInt(harmonic, 'data', 0) };
    const grace = child(n, 'grace');
    if (grace) {
      const transition = grace.attrs.transition;
      note.grace = {
        fret: attrInt(grace, 'fret', 0),
        duration: [16, 32, 64].includes(attrInt(grace, 'duration', 16)) ? attrInt(grace, 'duration', 16) : 16,
        transition: transition === 'slide' || transition === 'bend' || transition === 'hammer' ? transition : 'none',
        onBeat: grace.attrs.onBeat === 'true',
        dead: grace.attrs.dead === 'true',
      };
    }
    const trill = child(n, 'trill');
    if (trill) note.trill = { fret: attrInt(trill, 'fret', 0), duration: attrInt(trill, 'duration', 16) };
    const picking = child(n, 'tremoloPicking');
    if (picking) note.tremoloPicking = attrInt(picking, 'duration', 16);
    notes.push(note);
  }
  return notes;
}

function xmlPoints(node: XmlNode): TgPoint[] {
  return kids(node, 'point').map((p) => ({ position: attrInt(p, 'position'), value: attrInt(p, 'value') }));
}

// ---- Formats 1.1 to 1.5 (binary) ----

const BEAT_HAS_NEXT = 0x01;
const BEAT_HAS_STROKE = 0x02;
const BEAT_HAS_CHORD = 0x04;
const BEAT_HAS_TEXT = 0x08;
const BEAT_HAS_VOICE = 0x10;
const BEAT_HAS_VOICE_CHANGES = 0x20;
const VOICE_HAS_NOTES = 0x01;
const VOICE_NEXT_DURATION = 0x02;
const NOTE_HAS_NEXT = 0x01;
const NOTE_TIED = 0x02;
const NOTE_EFFECT = 0x04;
const NOTE_VELOCITY = 0x08;

/** The effect header's bits for the effects that carry data. */
const EFFECT_BEND = 0x01;
const EFFECT_TREMOLO_BAR = 0x02;
const EFFECT_HARMONIC = 0x04;
const EFFECT_GRACE = 0x08;
const EFFECT_TRILL = 0x10;
const EFFECT_TREMOLO_PICKING = 0x20;
const BINARY_FLAGS: [number, TgFlag][] = [
  [0x40, 'vibrato'],
  [0x80, 'dead'],
  [0x100, 'slide'],
  [0x200, 'hammer'],
  [0x400, 'ghost'],
  [0x800, 'accent'],
  [0x1000, 'heavyAccent'],
  [0x2000, 'palmMute'],
  [0x4000, 'staccato'],
  [0x8000, 'tapping'],
  [0x10000, 'slapping'],
  [0x20000, 'popping'],
  [0x40000, 'fadeIn'],
  [0x80000, 'letRing'],
];
const BINARY_HARMONICS: TgHarmonicType[] = ['natural', 'artificial', 'tapped', 'pinch', 'semi'];
const BINARY_TRANSITIONS: TgTransition[] = ['none', 'slide', 'bend', 'hammer'];
const CLEFS: TgMeasure['clef'][] = ['treble', 'bass', 'tenor', 'alto'];

class BinReader {
  private pos = 0;
  constructor(private readonly data: Uint8Array) {}

  private need(n: number) {
    if (this.pos + n > this.data.length) throw damaged();
  }
  u8(): number {
    this.need(1);
    return this.data[this.pos++];
  }
  i8(): number {
    const v = this.u8();
    return v > 127 ? v - 256 : v;
  }
  i16(): number {
    this.need(2);
    const v = (this.data[this.pos] << 8) | this.data[this.pos + 1];
    this.pos += 2;
    return v > 32767 ? v - 65536 : v;
  }
  i32(): number {
    this.need(4);
    const d = this.data;
    const v = ((d[this.pos] << 24) | (d[this.pos + 1] << 16) | (d[this.pos + 2] << 8) | d[this.pos + 3]) | 0;
    this.pos += 4;
    return v;
  }
  /** `length` UTF-16 characters, big-endian. */
  chars(length: number): string {
    if (length < 0) throw damaged();
    this.need(length * 2);
    let s = '';
    for (let i = 0; i < length; i++, this.pos += 2) s += String.fromCharCode((this.data[this.pos] << 8) | this.data[this.pos + 1]);
    return s;
  }
  /** A string whose length is one byte. */
  str8(): string {
    return this.chars(this.u8());
  }
  /** A string whose length is four bytes. */
  str32(): string {
    return this.chars(this.i32());
  }
}

export function readTgBinary(data: Uint8Array): TgSong {
  const r = new BinReader(data);
  let header: string;
  try {
    header = r.str8();
  } catch {
    throw new Error('This is not a TuxGuitar file.');
  }
  const m = /^TuxGuitar File Format - (\d+)\.(\d+)/.exec(header);
  if (!m) throw new Error('This is not a TuxGuitar file.');
  const major = Number(m[1]);
  const minor = Number(m[2]);
  if (major > 1) throw new Error(`This file was saved by a newer TuxGuitar (file format ${m[1]}.${m[2]}) than C-Tab can read.`);
  if (minor < 1) throw new Error(`TuxGuitar file format ${m[1]}.${m[2]} is not supported. Open the file in TuxGuitar 1.6 or later and save it again.`);

  const song: TgSong = {
    name: r.str8(),
    artist: r.str8(),
    album: r.str8(),
    author: r.str8(),
    date: '',
    copyright: '',
    writer: '',
    transcriber: '',
    comments: '',
    channels: [],
    headers: [],
    tracks: [],
  };
  // 1.1 has no further song information; 1.2 on has it; 1.3 on has channels apart from the tracks.
  if (minor >= 2) {
    song.date = r.str8();
    song.copyright = r.str8();
    song.writer = r.str8();
    song.transcriber = r.str8();
    song.comments = r.str32();
  }
  const separateChannels = minor >= 3;
  if (separateChannels) {
    for (let i = checkCount(r.u8()); i > 0; i--) {
      const channel: TgChannel = { id: r.i16(), bank: r.u8(), program: r.u8(), volume: r.u8(), balance: r.u8(), params: {} };
      r.u8(); // chorus
      r.u8(); // reverb
      r.u8(); // phaser
      r.u8(); // tremolo
      r.str8(); // name
      for (let p = checkCount(r.i16()); p > 0; p--) {
        const key = r.str8();
        channel.params[key] = r.str32();
      }
      song.channels.push(channel);
    }
  }

  let previous: TgHeader | undefined;
  for (let i = checkCount(r.i16()); i > 0; i--) {
    previous = binaryHeader(r, previous);
    song.headers.push(previous);
  }

  for (let i = checkCount(r.u8()); i > 0; i--) song.tracks.push(binaryTrack(r, song, separateChannels));
  return song;
}

function binaryDuration(r: BinReader): TgDuration {
  const h = r.u8();
  const value = r.i8();
  const d: TgDuration = { value, dots: h & 2 ? 2 : h & 1 ? 1 : 0, enters: 1, times: 1 };
  if (h & 4) {
    d.enters = Math.max(1, r.i8());
    d.times = Math.max(1, r.i8());
  }
  return d;
}

function binaryHeader(r: BinReader, prev: TgHeader | undefined): TgHeader {
  const h = r.u8();
  const out: TgHeader = {
    numerator: prev?.numerator ?? 4,
    denominator: prev?.denominator ?? 4,
    tempo: prev?.tempo ?? 120,
    repeatOpen: !!(h & 0x04),
    repeatClose: 0,
    alternatives: 0,
    tripletFeel: prev?.tripletFeel ?? 0,
    lineBreak: false,
  };
  if (h & 0x01) {
    out.numerator = r.i8();
    out.denominator = binaryDuration(r).value;
  }
  if (h & 0x02) out.tempo = Math.max(1, r.i16());
  if (h & 0x08) out.repeatClose = Math.max(0, r.i16());
  if (h & 0x10) out.alternatives = r.u8();
  if (h & 0x20) {
    out.marker = r.str8() || undefined;
    r.u8(); // colour: red, green, blue
    r.u8();
    r.u8();
  }
  if (h & 0x40) {
    const feel = r.i8();
    out.tripletFeel = feel === 2 ? 1 : feel === 3 ? 2 : 0;
  }
  return out;
}

function binaryTrack(r: BinReader, song: TgSong, separateChannels: boolean): TgTrack {
  const h = r.u8();
  const track: TgTrack = {
    name: r.str8(),
    channelId: 0,
    solo: !!(h & 0x01),
    mute: !!(h & 0x02),
    offset: 0,
    color: [255, 0, 0],
    strings: [],
    measures: [],
  };
  if (separateChannels) {
    track.channelId = r.i16();
  } else {
    // The channel is part of the track: which MIDI channel, its effects channel, then its sound.
    const midiChannel = r.u8();
    r.u8();
    const channel: TgChannel = { id: 0, bank: midiChannel === 9 ? 128 : 0, program: r.u8(), volume: r.u8(), balance: r.u8(), params: { 'gm-channel-1': String(midiChannel) } };
    r.u8(); // chorus
    r.u8(); // reverb
    r.u8(); // phaser
    r.u8(); // tremolo
    // Tracks on the same MIDI channel share one channel, as TuxGuitar does when it opens them.
    const same = song.channels.find((c) => c.params['gm-channel-1'] === String(midiChannel));
    if (same) track.channelId = same.id;
    else {
      channel.id = song.channels.length + 1;
      song.channels.push(channel);
      track.channelId = channel.id;
    }
  }

  let clef: TgMeasure['clef'] = 'treble';
  let key = 0;
  for (let i = 0; i < song.headers.length; i++) {
    const measure = binaryMeasure(r);
    // The clef and key follow the beats, and stay as they were when not stated.
    if (measure.clef !== undefined) clef = measure.clef;
    if (measure.key !== undefined) key = measure.key;
    track.measures.push({ clef, key, beats: measure.beats });
  }
  for (let i = r.u8(); i > 0; i--) track.strings.push(r.i8());
  track.offset = -24 + r.i8();
  track.color = [r.u8(), r.u8(), r.u8()];
  if (h & 0x04) {
    const from = r.i16();
    const text = r.str32();
    if (text) track.lyrics = { from, text };
  }
  return track;
}

interface VoiceState {
  start: number;
  velocity: number;
  flags: number;
  duration: TgDuration;
}

function binaryMeasure(r: BinReader): { beats: TgBeat[]; clef?: TgMeasure['clef']; key?: number } {
  const header = r.u8();
  const voices: VoiceState[] = [0, 1].map(() => ({ start: 0, velocity: 95, flags: 0, duration: { value: 4, dots: 0, enters: 1, times: 1 } }));
  const beats: TgBeat[] = [];
  let now = 0;
  let h = BEAT_HAS_NEXT;
  while (h & BEAT_HAS_NEXT) {
    h = r.u8();
    // A beat starts where the earliest of the voices that are still going on continues.
    let next = -1;
    for (const v of voices) if (v.start > now && (next < 0 || v.start < next)) next = v.start;
    if (next > now) now = next;
    const beat: TgBeat = { start: now, voices: [null, null] };
    for (let i = 0; i < 2; i++) {
      const shift = i * 2;
      if (!(h & (BEAT_HAS_VOICE << shift))) continue;
      const v = voices[i];
      if (h & (BEAT_HAS_VOICE_CHANGES << shift)) v.flags = r.u8();
      if (v.flags & VOICE_NEXT_DURATION) v.duration = binaryDuration(r);
      const notes = v.flags & VOICE_HAS_NOTES ? binaryNotes(r, v) : [];
      v.start += durationTicks(v.duration);
      beat.voices[i] = { duration: { ...v.duration }, notes };
    }
    if (h & BEAT_HAS_STROKE) {
      const direction = r.i8();
      r.i8(); // how fast
      if (direction === 1) beat.stroke = 'up';
      else if (direction === -1) beat.stroke = 'down';
    }
    if (h & BEAT_HAS_CHORD) {
      const count = Math.max(0, r.i8());
      const name = r.str8();
      const firstFret = r.i8();
      const frets: number[] = [];
      for (let i = 0; i < count; i++) frets.push(r.i8());
      beat.chord = { name, firstFret, frets };
    }
    if (h & BEAT_HAS_TEXT) beat.text = r.str8() || undefined;
    beats.push(beat);
  }
  const out: { beats: TgBeat[]; clef?: TgMeasure['clef']; key?: number } = { beats };
  if (header & 0x01) out.clef = CLEFS[r.i8() - 1] ?? 'treble';
  if (header & 0x02) out.key = r.i8();
  return out;
}

function binaryNotes(r: BinReader, state: VoiceState): TgNote[] {
  const notes: TgNote[] = [];
  let h = NOTE_HAS_NEXT;
  while (h & NOTE_HAS_NEXT) {
    h = r.u8();
    const fret = r.i8();
    const string = r.i8();
    if (h & NOTE_VELOCITY) state.velocity = r.i8();
    const note: TgNote = { string, fret, velocity: state.velocity, tie: !!(h & NOTE_TIED), flags: new Set() };
    if (h & NOTE_EFFECT) binaryEffect(r, note);
    notes.push(note);
  }
  return notes;
}

function binaryEffect(r: BinReader, note: TgNote) {
  const h = (r.u8() << 16) | (r.u8() << 8) | r.u8();
  if (h & EFFECT_BEND) {
    note.bend = [];
    for (let i = r.i8(); i > 0; i--) note.bend.push({ position: r.i8(), value: r.i8() });
  }
  if (h & EFFECT_TREMOLO_BAR) {
    note.tremoloBar = [];
    // The value is stored from the lowest possible (-12) up.
    for (let i = r.i8(); i > 0; i--) note.tremoloBar.push({ position: r.i8(), value: r.i8() - 12 });
  }
  if (h & EFFECT_HARMONIC) {
    const type = r.i8();
    note.harmonic = { type: BINARY_HARMONICS[type - 1] ?? 'natural', data: type === 1 ? 0 : r.i8() };
  }
  if (h & EFFECT_GRACE) {
    const flags = r.u8();
    const fret = r.i8();
    const duration = r.i8();
    r.i8(); // dynamic
    const transition = r.i8();
    note.grace = {
      fret,
      duration: GRACE_BY_CODE[duration] ?? 16,
      transition: BINARY_TRANSITIONS[transition] ?? 'none',
      onBeat: !!(flags & 0x02),
      dead: !!(flags & 0x01),
    };
  }
  if (h & EFFECT_TRILL) note.trill = { fret: r.i8(), duration: r.i8() };
  if (h & EFFECT_TREMOLO_PICKING) note.tremoloPicking = r.i8();
  for (const [bit, flag] of BINARY_FLAGS) if (h & bit) note.flags.add(flag);
}
