import { barTicks, beatTicks } from '../model/durations';
import { DRUM_LANES } from '../model/instruments';
import { DIRECTIONS, directionLabel } from '../model/directions';
import { lyricsByBeat } from '../model/lyrics';
import { tempoRamps } from '../model/expression';
import { pitchName } from '../model/pitch';
import { swingLabel } from '../model/swing';
import type { Beat, Note, Song, Track } from '../model/types';
import { shapeText } from '../model/chords';

/**
 * Plain-text ("ASCII") tablature, for forums, chat and e-mail.
 *
 *   e|-----0---|-3h5-----|
 *   B|---1-----|-----3/5-|
 *
 * Spacing follows time: each beat gets dashes by its length, and both voices share the
 * columns, so notes that sound together line up.
 */
export interface AsciiTabOptions {
  /** Track indexes to include; default: every track that has notes. */
  tracks?: number[];
  /** First and last bar (inclusive); default: the whole song. */
  bars?: [number, number];
  /** Line width in characters (default 80). */
  width?: number;
  /** Title, tuning and the symbol legend (default true). */
  header?: boolean;
}

export const ASCII_LEGEND = [
  'h hammer-on   p pull-off   / \\ slide   b bend   r release   pb pre-bend',
  '~ vibrato   x dead note   (n) ghost note   <n> natural harmonic   [n] other harmonic',
  't tap   trN trill to fret N   PM palm mute   |: :| repeat',
].join('\n');

interface Annotation {
  col: number;
  text: string;
}

/** One bar, laid out: the text of each staff line and what goes above it. */
interface BarBlock {
  lines: string[];
  above: Annotation[][];
  /** Columns from a PM start to its end, per palm-mute run. */
  palmMute: [number, number][];
  /** Lyrics under the staff, one row per verse. */
  below: Annotation[][];
}

/** Rows above the staff: sections and endings, then tempo, chords and text. */
const ROW_SECTIONS = 0;
const ROW_TEXT = 1;

export function asciiTab(song: Song, opts: AsciiTabOptions = {}): string {
  const width = Math.max(30, opts.width ?? 80);
  const last = song.masterBars.length - 1;
  const [from, to] = opts.bars ?? [0, last];
  const first = Math.max(0, Math.min(last, from));
  const end = Math.max(first, Math.min(last, to));
  const trackIds = (opts.tracks ?? song.tracks.map((_, i) => i).filter((i) => hasNotes(song.tracks[i], first, end))).filter(
    (i) => song.tracks[i],
  );

  const out: string[] = [];
  if (opts.header !== false) {
    const m = song.meta;
    const title = [m.title || 'Untitled', m.artist].filter(Boolean).join(' - ');
    out.push(title);
    if (m.subtitle) out.push(m.subtitle);
    if (m.tabber) out.push(`Tab by ${m.tabber}`);
    out.push(`Tempo: ${song.tempo} bpm${song.masterBars[0].tripletFeel ? `, ${swingLabel(song.masterBars[0].tripletFeel).toLowerCase()}` : ''}`, '');
  }

  for (const ti of trackIds) {
    const track = song.tracks[ti];
    if (opts.header !== false || trackIds.length > 1) {
      if (trackIds.length > 1 || opts.header !== false) out.push(`${track.name}`);
      if (opts.header !== false && track.kind !== 'drums') {
        const low = [...track.tuning].reverse().map((p) => pitchName(p, false));
        let line = `Tuning: ${low.join(' ')}`;
        if (track.capo) line += `   Capo: fret ${track.capo}`;
        out.push(line);
        const chords = usedChords(track, first, end);
        if (chords.length) out.push(`Chords: ${chords.join('   ')}`);
      }
      out.push('');
    }
    out.push(...trackSystems(song, track, first, end, width), '');
  }

  if (opts.header !== false) out.push(ASCII_LEGEND, '');
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

/** "Am x02210" for each chord with a diagram used in the bars, in order of first use. */
function usedChords(track: Track, from: number, to: number): string[] {
  const names: string[] = [];
  for (let b = from; b <= to; b++)
    for (const v of track.bars[b]?.voices ?? [])
      for (const beat of v.beats) if (beat.chord && !names.includes(beat.chord)) names.push(beat.chord);
  return names.flatMap((n) => {
    const shape = track.chords?.[n];
    return shape && shape.frets.length === track.tuning.length ? [`${n} ${shapeText(shape)}`] : [];
  });
}

function hasNotes(track: Track, from: number, to: number): boolean {
  for (let b = from; b <= to; b++) for (const v of track.bars[b]?.voices ?? []) if (v.beats.some((x) => x.notes.length)) return true;
  return false;
}

/** Row names: string names (the higher of two equal names in lower case), or drum lanes. */
function rowNames(track: Track, rows: number[]): string[] {
  let names: string[];
  if (track.kind === 'drums') {
    names = rows.map((r) => DRUM_LANES.find((l) => l.id === track.tuning[r])?.short ?? `D${track.tuning[r]}`);
  } else {
    const plain = track.tuning.map((p) => pitchName(p, false));
    names = rows.map((r) => (plain.slice(r + 1).includes(plain[r]) ? plain[r].toLowerCase() : plain[r]));
  }
  const w = Math.max(...names.map((n) => n.length));
  return names.map((n) => n.padEnd(w));
}

/** The staff lines shown: every string, or only the drum lanes that are played. */
function trackRows(track: Track, from: number, to: number): number[] {
  if (track.kind !== 'drums') return track.tuning.map((_, i) => i);
  const used = new Set<number>();
  for (let b = from; b <= to; b++)
    for (const v of track.bars[b]?.voices ?? []) for (const beat of v.beats) for (const n of beat.notes) used.add(n.string);
  const rows = track.tuning.map((_, i) => i).filter((i) => used.has(i));
  return rows.length ? rows : [0];
}

function trackSystems(song: Song, track: Track, from: number, to: number, width: number): string[] {
  const lyrics = lyricsByBeat(track);
  const verses = track.lyrics?.length ?? 0;
  const rows = trackRows(track, from, to);
  const names = rowNames(track, rows);
  const prefix = names[0].length + 1;
  const out: string[] = [];
  let line: BarBlock[] = [];
  let used = prefix;
  const flush = () => {
    if (line.length) out.push(...renderSystem(line, names), '');
    line = [];
    used = prefix;
  };
  for (let b = from; b <= to; b++) {
    const block = layoutBar(song, track, b, rows, b === from, lyrics, verses);
    const w = block.lines[0].length;
    if (line.length && used + w > width) flush();
    line.push(block);
    used += w;
  }
  flush();
  return out;
}

function renderSystem(blocks: BarBlock[], names: string[]): string[] {
  const lines = names.map((n) => `${n}|`);
  const above: Annotation[][] = [[], []];
  const below: Annotation[][] = Array.from({ length: Math.max(0, ...blocks.map((b) => b.below.length)) }, () => []);
  const pm: [number, number][] = [];
  let x = lines[0].length;
  for (const b of blocks) {
    b.lines.forEach((l, i) => (lines[i] += l));
    b.above.forEach((row, r) => row.forEach((a) => above[r].push({ col: a.col + x, text: a.text })));
    b.below.forEach((row, r) => row.forEach((a) => below[r].push({ col: a.col + x, text: a.text })));
    for (const [s, e] of b.palmMute) {
      const prev = pm[pm.length - 1];
      // A run that continues from the previous bar stays one run.
      if (prev && prev[1] >= s + x - 2) prev[1] = e + x;
      else pm.push([s + x, e + x]);
    }
    x += b.lines[0].length;
  }
  const result: string[] = [];
  for (const row of above) if (row.length) result.push(placeText(row));
  if (pm.length) {
    let s = '';
    for (const [a, e] of pm) s = s.padEnd(a) + 'PM' + '-'.repeat(Math.max(0, e - a - 2)) + (e - a > 3 ? '|' : '');
    result.push(s.trimEnd());
  }
  return [...result, ...lines, ...below.filter((row) => row.length).map(placeText)];
}

/** Writes texts at their columns; one that would overlap the previous starts after it. */
function placeText(items: Annotation[]): string {
  let s = '';
  for (const a of [...items].sort((p, q) => p.col - q.col)) s = (s.length > a.col ? s + ' ' : s.padEnd(a.col)) + a.text;
  return s;
}

/** Dashes after a beat, by its length: 1 for a 32nd up to 6 for a whole note. */
function gap(ticks: number): number {
  return Math.max(1, Math.min(6, Math.round(1 + Math.log2(Math.max(1, ticks) / 120))));
}

interface Column {
  tick: number;
  beats: { beat: Beat; voice: number; index: number }[];
}

function layoutBar(
  song: Song,
  track: Track,
  b: number,
  rows: number[],
  firstOfExport: boolean,
  lyrics: Map<Beat, string[]>,
  verses: number,
): BarBlock {
  const below: Annotation[][] = Array.from({ length: verses }, () => []);
  const mb = song.masterBars[b];
  const bar = track.bars[b];
  const key = (t: number) => Math.round(t * 1000);
  const byTick = new Map<number, Column>();
  let end = barTicks(mb);
  let content = 0;
  bar.voices.forEach((v, voice) => {
    let t = 0;
    v.beats.forEach((beat, index) => {
      // Grace notes take no time: each gets its own column just before the next beat.
      let graces = 0;
      if (beat.grace) for (let k = index; k < v.beats.length && v.beats[k].grace; k++) graces++;
      const at = t - graces * 0.01;
      const col = byTick.get(key(at)) ?? { tick: at, beats: [] };
      col.beats.push({ beat, voice, index });
      byTick.set(key(at), col);
      t += beatTicks(beat);
    });
    end = Math.max(end, t);
    content = Math.max(content, t);
  });
  if (b === 0 && mb.pickup && content > 0) end = content;
  const columns = [...byTick.values()].sort((p, q) => p.tick - q.tick);

  const lines = rows.map(() => (mb.repeatStart ? ':-' : '-'));
  const above: Annotation[][] = [[], []];
  const palmMute: [number, number][] = [];
  const targets = (mb.directions ?? []).filter((d) => DIRECTIONS.find((x) => x.id === d)?.kind === 'target').map(directionLabel);
  const jumps = (mb.directions ?? []).filter((d) => DIRECTIONS.find((x) => x.id === d)?.kind === 'jump').map(directionLabel);
  const sectionText = [mb.section ? `[${mb.section}]` : '', ...targets, mb.endings?.length ? `${mb.endings.join('.,')}.` : '']
    .filter(Boolean)
    .join(' ');
  if (sectionText) above[ROW_SECTIONS].push({ col: 0, text: sectionText });
  const prevTempo = b > 0 ? tempoAt(song, b - 1) : song.tempo;
  const ramp = tempoRamps(song).starts.get(b);
  const prevFeel = b > 0 ? song.masterBars[b - 1].tripletFeel : song.masterBars[0].tripletFeel;
  const tempoText = [
    mb.tripletFeel !== prevFeel || (firstOfExport && b > 0 && mb.tripletFeel) ? `(${mb.tripletFeel ? swingLabel(mb.tripletFeel).toLowerCase() : 'straight'})` : '',
    mb.tempo && (mb.tempo !== prevTempo || (firstOfExport && b > 0)) ? `(${mb.tempo} bpm)` : '',
    ramp ? (ramp === 'accel' ? 'accel.' : 'rit.') : '',
  ]
    .filter(Boolean)
    .join(' ');
  if (tempoText) above[ROW_SECTIONS].push({ col: sectionText ? sectionText.length + 1 : 0, text: tempoText });
  if (!columns.length) {
    const fill = '-'.repeat(gap(end));
    lines.forEach((_, i) => (lines[i] += fill));
  }

  let pmStart = -1;
  columns.forEach((col, ci) => {
    const x = lines[0].length;
    const next = ci + 1 < columns.length ? columns[ci + 1].tick : end;
    const cells = rows.map((r) => {
      for (const { beat, voice, index } of col.beats) {
        const n = beat.notes.find((note) => note.string === r);
        if (n) return track.kind === 'drums' ? drumText(n, track.tuning[r]) : noteText(n, beat, nextOnString(track, b, voice, index, r));
      }
      return '';
    });
    const sung = col.beats.flatMap(({ beat, voice }) => (voice === 0 ? (lyrics.get(beat) ?? []) : []));
    // Wide enough for its syllable too, so the lyrics stay under their notes.
    const w = Math.max(...cells.map((c) => c.length), ...sung.map((t) => t.length));
    const g = gap(next - col.tick);
    cells.forEach((c, i) => (lines[i] += c.padEnd(w, '-') + '-'.repeat(g)));
    const labels = col.beats.flatMap(({ beat }) => [beat.chord, beat.text]).filter((t): t is string => !!t);
    if (labels.length) above[ROW_TEXT].push({ col: x, text: labels.join(' ') });
    sung.forEach((t, vi) => t && below[vi]?.push({ col: x, text: t }));
    const muted = col.beats.some(({ beat }) => beat.notes.some((n) => n.palmMute));
    if (muted && pmStart < 0) pmStart = x;
    if (!muted && pmStart >= 0 && col.beats.some(({ beat }) => beat.notes.length)) {
      palmMute.push([pmStart, x - 1]);
      pmStart = -1;
    }
  });
  if (pmStart >= 0) palmMute.push([pmStart, lines[0].length]);

  const close = mb.repeatEnd ? ':|' : mb.doubleBar ? '||' : '|';
  lines.forEach((_, i) => (lines[i] += close));
  if (mb.repeatEnd && mb.repeatEnd > 2) above[ROW_TEXT].push({ col: lines[0].length - 2, text: `x${mb.repeatEnd}` });
  if (jumps.length) above[ROW_SECTIONS].push({ col: Math.max(0, lines[0].length - jumps.join(' ').length - 1), text: jumps.join(' ') });
  return { lines, above, palmMute, below };
}

function tempoAt(song: Song, bar: number): number {
  for (let b = bar; b >= 0; b--) if (song.masterBars[b].tempo) return song.masterBars[b].tempo!;
  return song.tempo;
}

/** The next note on the same string in the same voice, within this bar and the next. */
function nextOnString(track: Track, bar: number, voice: number, beat: number, string: number): Note | undefined {
  for (let b = bar; b <= bar + 1 && b < track.bars.length; b++) {
    const beats = track.bars[b].voices[voice]?.beats ?? [];
    for (let i = b === bar ? beat + 1 : 0; i < beats.length; i++) {
      const n = beats[i].notes.find((x) => x.string === string);
      if (n) return n;
    }
  }
  return undefined;
}

function bendText(n: Note): string {
  const bend = n.bend!;
  const top = Math.max(0, ...bend.points.map((p) => p.value));
  const to = n.fret + Math.max(1, Math.round(top / 2));
  switch (bend.kind) {
    case 'bendRelease':
      return `b${to}r${n.fret}`;
    case 'prebend':
    case 'prebendBend':
      return `pb${to}`;
    case 'release':
    case 'prebendRelease':
      return `pb${to}r${n.fret}`;
    default:
      return `b${to}`;
  }
}

function noteText(n: Note, beat: Beat, next: Note | undefined): string {
  // A tied note keeps sounding: nothing new is played.
  if (n.tie) return '';
  const f = String(n.fret);
  const core = n.dead ? 'x' : n.harmonic === 'natural' ? `<${f}>` : n.harmonic ? `[${f}]` : n.ghost ? `(${f})` : f;
  let pre = n.slideIn === 'below' ? '/' : n.slideIn === 'above' ? '\\' : '';
  if (n.tap || beat.technique === 'tap') pre += 't';
  let post = '';
  if (n.bend && !n.dead) post += bendText(n);
  if (n.trill !== undefined) post += `tr${n.trill}`;
  if (n.vibrato) post += n.vibrato === 'wide' ? '~~' : '~';
  if (n.hammer) post += next && next.fret < n.fret ? 'p' : 'h';
  if (n.slideOut) {
    const up = n.slideOut === 'up' || (n.slideOut !== 'down' && (!next || next.fret >= n.fret));
    post += up ? '/' : '\\';
  }
  return pre + core + post;
}

/** GM percussion keys of drums (the rest are cymbals and hi-hats). */
const DRUM_HEADS = new Set([35, 36, 37, 38, 39, 40, 41, 43, 45, 47, 48, 50]);

/** Cymbals are "x", drums "o"; accents in capitals, ghost notes "g". */
function drumText(n: Note, id: number): string {
  if (n.ghost) return 'g';
  const hit = DRUM_HEADS.has(id) ? 'o' : 'x';
  return n.accent ? hit.toUpperCase() : hit;
}
