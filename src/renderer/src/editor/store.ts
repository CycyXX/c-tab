import { create } from 'zustand';
import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import type { DurationValue, Song, StaffView } from '../model/types';
import { newSong } from '../model/factory';
import type { ScaleChoice } from '../model/scales';
import { DEFAULT_VIEW, type LayoutMode, type PageMode, type Panels } from '../../../shared/view';

enablePatches();

export interface Cursor {
  track: number;
  bar: number;
  voice: number;
  /** Beat index; may equal beats.length (the "append" slot after the last beat). */
  beat: number;
  string: number;
}

export interface InputState {
  duration: DurationValue;
  dots: 0 | 1 | 2;
  tuplet?: [number, number];
}

export interface ViewState {
  layout: LayoutMode;
  /** A4 sheets shown side by side in the page layout. */
  pages: PageMode;
  zoom: number;
  /** Notation size on the A4 sheets (the page layout only). */
  notation: number;
  multiTrack: boolean;
  /** Panels on screen (View > Panels). */
  panels: Panels;
  sidebarWidth: number;
  /** Scale shown on the fretboard (Tools > Scale Finder). */
  scale: ScaleChoice | null;
  staff: StaffView | null;
}

/** Each pass of the loop plays `step` faster, from `from` up to `to` (1 = 100 %). */
export interface SpeedTrainer {
  on: boolean;
  from: number;
  to: number;
  step: number;
}

export interface PlayState {
  playing: boolean;
  ready: boolean;
  loop: boolean;
  metronome: boolean;
  countIn: boolean;
  /** Play each note as it is entered. */
  preview: boolean;
  speed: number;
  /** The cursor's track plays at full volume, the other tracks quieter. */
  focus: boolean;
  trainer: SpeedTrainer;
  /** Seconds, for display. */
  time: number;
  endTime: number;
}

export type DialogState =
  | { type: 'song' }
  | { type: 'new' }
  | { type: 'track'; track: number | null }
  | { type: 'bar' }
  | { type: 'bend' }
  | { type: 'text'; field: 'text' | 'section' }
  | { type: 'chord' }
  | { type: 'dynamics' }
  | { type: 'tuplet' }
  | { type: 'shortcuts' }
  | { type: 'palette' }
  | { type: 'trainer' }
  | { type: 'lyrics' }
  | { type: 'tuner' }
  | { type: 'whammy' }
  | { type: 'rasgueado' }
  | { type: 'fingering' }
  | { type: 'finder'; tab: 'chords' | 'scales' }
  | { type: 'preferences' }
  | { type: 'reference' }
  | { type: 'print' }
  | { type: 'recover'; json: string };

interface HistoryEntry {
  id: number;
  label: string;
  patches: Patch[];
  inverse: Patch[];
  cursorBefore: Cursor;
  cursorAfter: Cursor;
  mergeKey?: string;
  time: number;
}

export interface EditorState {
  song: Song;
  filePath: string | null;
  cursor: Cursor;
  /** Selection anchor; the selection spans anchor..cursor. Null = no selection. */
  anchor: Cursor | null;
  /**
   * Single notes picked in the tab (Ctrl+click, Ctrl+drag), in song order; note commands act
   * on them. Each is the note's beat position and its string.
   */
  picked: Cursor[];
  input: InputState;
  view: ViewState;
  play: PlayState;
  dialog: DialogState | null;
  status: string;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  /** Change id of the song below the oldest undo step (0 = as loaded; set when old steps are dropped). */
  baseChangeId: number;
  savedChangeId: number;
  /** Duration of the last score render (ms), shown in the status bar. */
  renderMs: number;
}

export const initialCursor: Cursor = { track: 0, bar: 0, voice: 0, beat: 0, string: 0 };

let changeCounter = 0;

export const useEditor = create<EditorState>()(() => ({
  song: newSong(),
  filePath: null,
  cursor: { ...initialCursor },
  anchor: null,
  picked: [],
  input: { duration: 8, dots: 0 },
  view: { ...DEFAULT_VIEW, multiTrack: false, scale: null, staff: null },
  play: { playing: false, ready: false, loop: false, metronome: false, countIn: false, preview: true, speed: 1, focus: false, trainer: { on: false, from: 0.6, to: 1, step: 0.05 }, time: 0, endTime: 0 },
  dialog: null,
  status: '',
  undoStack: [],
  redoStack: [],
  baseChangeId: 0,
  savedChangeId: 0,
  renderMs: 0,
}));

/** Undo steps kept; older ones are dropped. */
const HISTORY_LIMIT = 500;

export const getState = () => useEditor.getState();
export const setState = useEditor.setState;

/** Identifies the song's current content: the id of the newest undo step. */
export function currentChangeId(s: EditorState = getState()): number {
  return s.undoStack.length ? s.undoStack[s.undoStack.length - 1].id : s.baseChangeId;
}

export function isDirty(s: EditorState = getState()): boolean {
  return currentChangeId(s) !== s.savedChangeId;
}

export interface EditOptions {
  /** Consecutive edits with the same key within `mergeMs` become one undo step. */
  mergeKey?: string;
  mergeMs?: number;
  keepSelection?: boolean;
}

/**
 * Applies an undoable change to the song. The recipe mutates an immer draft and may
 * return the new cursor.
 */
export function edit(
  label: string,
  recipe: (song: Draft<Song>, cursor: Cursor) => Cursor | void,
  opts: EditOptions = {},
): boolean {
  const s = getState();
  let nextCursor: Cursor = s.cursor;
  const [song, patches, inverse] = produceWithPatches(s.song, (draft) => {
    const c = recipe(draft, { ...s.cursor });
    if (c) nextCursor = c;
  });
  if (patches.length === 0) {
    if (nextCursor !== s.cursor) setState({ cursor: nextCursor });
    return false;
  }
  const now = performance.now();
  const top = s.undoStack[s.undoStack.length - 1];
  let undoStack: HistoryEntry[];
  let baseChangeId = s.baseChangeId;
  if (opts.mergeKey && top && top.mergeKey === opts.mergeKey && now - top.time < (opts.mergeMs ?? 700)) {
    const merged: HistoryEntry = {
      ...top,
      // A new id: the merged step is different content from the one that may have been saved.
      id: ++changeCounter,
      patches: [...top.patches, ...patches],
      inverse: [...inverse, ...top.inverse],
      cursorAfter: nextCursor,
      time: now,
    };
    undoStack = [...s.undoStack.slice(0, -1), merged];
  } else {
    const entry: HistoryEntry = {
      id: ++changeCounter,
      label,
      patches,
      inverse,
      cursorBefore: s.cursor,
      cursorAfter: nextCursor,
      mergeKey: opts.mergeKey,
      time: now,
    };
    undoStack = [...s.undoStack, entry];
    if (undoStack.length > HISTORY_LIMIT) {
      const dropped = undoStack.splice(0, undoStack.length - HISTORY_LIMIT);
      baseChangeId = dropped[dropped.length - 1].id;
    }
  }
  setState({
    song,
    cursor: clampCursor(song, nextCursor),
    undoStack,
    baseChangeId,
    redoStack: [],
    anchor: opts.keepSelection ? s.anchor : null,
    picked: opts.keepSelection ? s.picked : [],
    status: label,
  });
  return true;
}

export function undo() {
  const s = getState();
  const entry = s.undoStack[s.undoStack.length - 1];
  if (!entry) return;
  const song = applyPatches(s.song, entry.inverse);
  setState({
    song,
    cursor: clampCursor(song, entry.cursorBefore),
    undoStack: s.undoStack.slice(0, -1),
    redoStack: [...s.redoStack, entry],
    anchor: null,
    picked: [],
    status: `Undo: ${entry.label}`,
  });
}

export function redo() {
  const s = getState();
  const entry = s.redoStack[s.redoStack.length - 1];
  if (!entry) return;
  const song = applyPatches(s.song, entry.patches);
  setState({
    song,
    cursor: clampCursor(song, entry.cursorAfter),
    undoStack: [...s.undoStack, entry],
    redoStack: s.redoStack.slice(0, -1),
    anchor: null,
    picked: [],
    status: `Redo: ${entry.label}`,
  });
}

/** Replaces the whole document (new/open), clearing history. */
export function loadDocument(song: Song, filePath: string | null) {
  setState({
    song,
    filePath,
    cursor: clampCursor(song, { ...initialCursor }),
    anchor: null,
    picked: [],
    undoStack: [],
    redoStack: [],
    baseChangeId: 0,
    savedChangeId: 0,
    status: filePath ? `Opened ${filePath}` : 'New song',
  });
}

/**
 * Records that the song was saved. Pass the change id taken before the (asynchronous) write,
 * so edits made while saving still count as unsaved.
 */
export function markSaved(filePath: string, changeId = currentChangeId()) {
  setState({ filePath, savedChangeId: changeId, status: `Saved ${filePath}` });
}

export function clampCursor(song: Song, c: Cursor): Cursor {
  const track = Math.max(0, Math.min(song.tracks.length - 1, c.track));
  const t = song.tracks[track];
  const bar = Math.max(0, Math.min(song.masterBars.length - 1, c.bar));
  const voice = Math.max(0, Math.min(1, c.voice));
  const beats = t.bars[bar].voices[voice]?.beats.length ?? 0;
  const beat = Math.max(0, Math.min(beats, c.beat));
  const string = Math.max(0, Math.min(t.tuning.length - 1, c.string));
  if (track === c.track && bar === c.bar && voice === c.voice && beat === c.beat && string === c.string) return c;
  return { track, bar, voice, beat, string };
}
