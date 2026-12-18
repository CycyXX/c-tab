import { emptyBar, emptyMeta, newId, newMasterBar, newTrack } from '../model/factory';
import { DURATIONS } from '../model/durations';
import { clampCapo, clampInt, clampPitch, clampTempo, clampTimeDen, clampTimeNum } from '../model/limits';
import { MAX_FRET } from '../model/pitch';
import type { Bar, Beat, ChordShape, Direction, MasterBar, Note, Rasgueado, ReferenceAudio, Song, Track, TrackKind } from '../model/types';
import { DIRECTION_IDS } from '../model/directions';
import { SWING_IDS } from '../model/swing';
import { MAX_VERSES } from '../model/lyrics';
import { RASGUEADO_IDS, WHAMMY_RANGE } from '../model/expression';

/** The .ctab format version this build writes. */
export const CURRENT_VERSION = 1;

export function serializeSong(song: Song): string {
  return JSON.stringify(song, null, 1);
}

export class SongFormatError extends Error {}

type Raw = Record<string, unknown>;

const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** Upgrades the raw JSON of an older format version to the current one. */
function migrate(raw: Raw, version: number): Raw {
  // Version 1 is the first format; later versions add their steps here, oldest first:
  // if (version < 2) raw = toVersion2(raw);
  void version;
  return raw;
}

/**
 * Parses a .ctab file and repairs anything that would break the editor's invariants
 * (missing bars, missing voices, bad values), so a hand-edited file still opens.
 */
export function parseSong(text: string): Song {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SongFormatError('The file is not valid JSON.');
  }
  if (!isObj(raw) || raw.format !== 'ctab') throw new SongFormatError('This is not a C-Tab song file.');
  const version = raw.version === undefined ? 1 : raw.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
    throw new SongFormatError('The file has an unknown format version.');
  if (version > CURRENT_VERSION) throw new SongFormatError('This file was made by a newer version of C-Tab.');
  const s = migrate(raw, version);

  const meta = emptyMeta();
  if (isObj(s.meta)) for (const k of Object.keys(meta) as (keyof typeof meta)[]) meta[k] = str(s.meta[k], meta[k]);

  const masterBars = arr(s.masterBars).map(parseMasterBar);
  if (!masterBars.length) masterBars.push(newMasterBar());

  const tracks = arr(s.tracks)
    .filter(isObj)
    .map((t, i) => parseTrack(t, i, masterBars.length));
  if (!tracks.length) throw new SongFormatError('The song has no tracks.');
  // Track ids must be unique (undo patches and the UI tell tracks apart by them).
  const ids = new Set<string>();
  for (const t of tracks) {
    if (ids.has(t.id)) t.id = newId();
    ids.add(t.id);
  }

  const song: Song = {
    format: 'ctab',
    version: 1,
    meta,
    tempo: clampTempo(s.tempo),
    masterBars,
    tracks,
  };
  const reference = parseReference(s.reference, masterBars.length);
  if (reference) song.reference = reference;
  return song;
}

function parseMasterBar(v: unknown, index: number): MasterBar {
  const m = isObj(v) ? v : {};
  const mb: MasterBar = { num: clampTimeNum(m.num), den: clampTimeDen(m.den), key: clampInt(m.key, [-7, 7], 0) };
  if (m.minor === true) mb.minor = true;
  if (typeof m.tempo === 'number' && m.tempo > 0) mb.tempo = clampTempo(m.tempo);
  if (m.repeatStart === true) mb.repeatStart = true;
  const repeat = clampInt(m.repeatEnd, [0, 99], 0);
  if (repeat >= 2) mb.repeatEnd = repeat;
  const endings = arr(m.endings).filter((e): e is number => Number.isInteger(e) && (e as number) >= 1 && (e as number) <= 8);
  if (endings.length) mb.endings = [...new Set(endings)].sort((a, b) => a - b);
  if (typeof m.section === 'string' && m.section) mb.section = m.section;
  if (typeof m.tripletFeel === 'string' && SWING_IDS.has(m.tripletFeel)) mb.tripletFeel = m.tripletFeel as MasterBar['tripletFeel'];
  if (m.doubleBar === true) mb.doubleBar = true;
  if (m.lineBreak === true) mb.lineBreak = true;
  else if (m.noBreak === true && index > 0) mb.noBreak = true;
  const dirs = arr(m.directions).filter((d): d is Direction => typeof d === 'string' && DIRECTION_IDS.has(d));
  if (dirs.length) mb.directions = [...new Set(dirs)];
  if (index === 0 && m.pickup === true) mb.pickup = true;
  if (m.tempoRamp === true && (index === 0 || mb.tempo)) mb.tempoRamp = true;
  return mb;
}

const KINDS: TrackKind[] = ['guitar', 'bass', 'drums'];

function parseTrack(t: Raw, index: number, barCount: number): Track {
  const kind: TrackKind = KINDS.includes(t.kind as TrackKind) ? (t.kind as TrackKind) : 'guitar';
  // Defaults for anything missing come from a new track of the same kind.
  const base = newTrack({ kind }, 0, index);
  const tuningIn = arr(t.tuning).filter((p): p is number => typeof p === 'number' && Number.isFinite(p));
  const tuning = tuningIn.length ? tuningIn.map((p) => clampPitch(p)) : base.tuning;
  const track: Track = {
    ...t,
    id: str(t.id) || base.id,
    name: str(t.name, base.name),
    kind,
    tuning,
    capo: kind === 'drums' ? 0 : clampCapo(t.capo),
    program: clampInt(t.program, [0, 127], base.program),
    volume: num(t.volume, 0, 1, base.volume),
    pan: num(t.pan, -1, 1, base.pan),
    mute: t.mute === true,
    solo: t.solo === true,
    color: /^#[0-9a-f]{6}$/i.test(str(t.color)) ? str(t.color) : base.color,
    view: t.view === 'both' || t.view === 'tab' || t.view === 'score' ? t.view : base.view,
    bars: [],
  } as Track;
  if (typeof t.tuningName !== 'string') delete track.tuningName;
  for (const k of ['reverb', 'delay', 'double', 'drive'] as const) {
    if (t[k] === undefined) continue;
    track[k] = num(t[k], 0, 1, 0);
  }
  if (t.eq !== undefined) {
    const eq = isObj(t.eq) ? t.eq : {};
    track.eq = { low: num(eq.low, -12, 12, 0), mid: num(eq.mid, -12, 12, 0), high: num(eq.high, -12, 12, 0) };
  }
  if (t.ringOut !== undefined) track.ringOut = t.ringOut === true;
  const verses = arr(t.lyrics)
    .filter(isObj)
    .filter((v) => typeof v.text === 'string' && v.text.trim())
    .slice(0, MAX_VERSES)
    .map((v) => ({ startBar: clampInt(v.startBar, [0, Math.max(0, barCount - 1)], 0), text: (v.text as string).slice(0, 100_000) }));
  if (verses.length) track.lyrics = verses;
  else delete track.lyrics;
  track.chords = parseChords(t.chords, tuning.length);
  if (!track.chords || kind === 'drums') delete track.chords;
  const bars = arr(t.bars);
  for (let i = 0; i < barCount; i++) track.bars.push(parseBar(bars[i], track));
  return track;
}

/** Chord diagrams: names up to 40 characters, one fret (-1 = not played) per string. */
function parseChords(v: unknown, strings: number): Record<string, ChordShape> | undefined {
  if (!isObj(v)) return undefined;
  const out: Record<string, ChordShape> = {};
  for (const [name, s] of Object.entries(v)) {
    if (!name.trim() || name.length > 40 || !isObj(s)) continue;
    const frets = arr(s.frets);
    if (frets.length !== strings || !frets.every((f) => Number.isInteger(f) && (f as number) >= -1 && (f as number) <= MAX_FRET)) continue;
    if (!frets.some((f) => (f as number) >= 0)) continue;
    out[name] = { frets: frets as number[], firstFret: clampInt(s.firstFret, [1, MAX_FRET], 1) };
  }
  return Object.keys(out).length ? out : undefined;
}

function parseBar(v: unknown, track: Track): Bar {
  const voices = isObj(v) ? arr(v.voices).slice(0, 2) : [];
  if (!voices.length) return emptyBar();
  return { voices: voices.map((voice) => ({ beats: arr(isObj(voice) ? voice.beats : []).filter(isObj).map((b) => parseBeat(b, track)) })) };
}

function parseBeat(b: Raw, track: Track): Beat {
  const beat = { ...b } as unknown as Beat;
  beat.duration = DURATIONS.includes(b.duration as Beat['duration']) ? (b.duration as Beat['duration']) : 4;
  if (b.dots === 1 || b.dots === 2) beat.dots = b.dots;
  else delete beat.dots;
  const tp = b.tuplet;
  if (Array.isArray(tp) && tp.length === 2 && tp.every((x) => Number.isInteger(x) && x >= 1 && x <= 32) && tp[0] !== tp[1])
    beat.tuplet = [tp[0], tp[1]];
  else delete beat.tuplet;
  if (b.grace === 'before' || b.grace === 'on') beat.grace = b.grace;
  else delete beat.grace;
  if (b.fermata === 'short' || b.fermata === 'medium' || b.fermata === 'long') beat.fermata = b.fermata;
  else delete beat.fermata;
  if (b.hairpin === 'cresc' || b.hairpin === 'dim') beat.hairpin = b.hairpin;
  else delete beat.hairpin;
  if (b.fadeIn === true) beat.fadeIn = true;
  else delete beat.fadeIn;
  const drums = track.kind === 'drums';
  if (!drums && typeof b.rasgueado === 'string' && RASGUEADO_IDS.includes(b.rasgueado as Rasgueado)) beat.rasgueado = b.rasgueado as Rasgueado;
  else delete beat.rasgueado;
  const whammy = isObj(b.whammy) ? arr(b.whammy.points).filter(isObj) : [];
  const [lo, hi] = WHAMMY_RANGE;
  if (!drums && whammy.length && whammy.length <= 16 && whammy.every((q) => typeof q.offset === 'number' && typeof q.value === 'number')) {
    beat.whammy = { points: whammy.map((q) => ({ offset: clampInt(q.offset, [0, 60], 0), value: clampInt(q.value, [lo, hi], 0) })) };
  } else delete beat.whammy;
  // One note per string, inside the track's strings and frets.
  const notes = new Map<number, Note>();
  for (const n of arr(b.notes)) {
    if (!isObj(n) || !Number.isInteger(n.string)) continue;
    const string = n.string as number;
    if (string < 0 || string >= track.tuning.length || notes.has(string)) continue;
    const fret = track.kind === 'drums' ? 0 : clampInt(n.fret, [0, MAX_FRET], 0);
    const note: Note = { ...(n as unknown as Note), string, fret };
    if (drums || !Number.isInteger(n.leftFinger) || (n.leftFinger as number) < 0 || (n.leftFinger as number) > 4) delete note.leftFinger;
    if (drums || !['p', 'i', 'm', 'a', 'c'].includes(n.rightFinger as string)) delete note.rightFinger;
    notes.set(string, note);
  }
  beat.notes = [...notes.values()].sort((x, y) => x.string - y.string);
  return beat;
}

function parseReference(v: unknown, barCount: number): ReferenceAudio | undefined {
  if (!isObj(v) || typeof v.path !== 'string' || !v.path) return undefined;
  const ref: ReferenceAudio = { path: v.path, offsetMs: num(v.offsetMs, -3_600_000, 3_600_000, 0), volume: num(v.volume, 0, 1, 1) };
  // Sync points: bars after the first, in order, each later in the recording than the one before.
  const points: { bar: number; ms: number }[] = [];
  let last = ref.offsetMs;
  for (const p of arr(v.syncPoints)) {
    if (!isObj(p) || !Number.isInteger(p.bar) || typeof p.ms !== 'number' || !Number.isFinite(p.ms)) continue;
    const bar = p.bar as number;
    if (bar < 1 || bar >= barCount || (points.length && bar <= points[points.length - 1].bar) || p.ms <= last) continue;
    points.push({ bar, ms: p.ms });
    last = p.ms;
  }
  if (points.length) ref.syncPoints = points;
  return ref;
}

export function suggestedFileName(song: Song, ext: string): string {
  const base = [song.meta.artist, song.meta.title].filter(Boolean).join(' - ') || 'Untitled';
  let name = base.replace(/[\\/:*?"<>|]/g, '_').replace(/[. ]+$/, '');
  // Windows reserves these names (with any extension).
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)) name = `_${name}`;
  return `${name || 'Untitled'}.${ext}`;
}
