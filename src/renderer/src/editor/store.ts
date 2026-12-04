import { create } from 'zustand';
import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import type { DurationValue, Song, StaffView } from '../model/types';
import { newSong } from '../model/factory';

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
  layout: 'page' | 'horizontal';
  zoom: number;
  multiTrack: boolean;
  fretboard: boolean;
  staff: StaffView | null;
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
  | { type: 'text'; field: 'text' | 'chord' | 'section' }
  | { type: 'dynamics' }
  | { type: 'tuplet' }
  | { type: 'shortcuts' }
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
  input: InputState;
  view: ViewState;
  play: PlayState;
  dialog: DialogState | null;
  status: string;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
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
  input: { duration: 8, dots: 0 },
  view: { layout: 'page', zoom: 1, multiTrack: false, fretboard: true, staff: null },
  play: { playing: false, ready: false, loop: false, metronome: false, countIn: false, preview: true, speed: 1, time: 0, endTime: 0 },
  dialog: null,
  status: '',
  undoStack: [],
  redoStack: [],
  savedChangeId: 0,
  renderMs: 0,
}));

export const getState = () => useEditor.getState();
export const setState = useEditor.setState;

export function currentChangeId(s: EditorState = getState()): number {
  return s.undoStack.length ? s.undoStack[s.undoStack.length - 1].id : 0;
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
  if (opts.mergeKey && top && top.mergeKey === opts.mergeKey && now - top.time < (opts.mergeMs ?? 700)) {
    const merged: HistoryEntry = {
      ...top,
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
    undoStack = [...s.undoStack, entry].slice(-500);
  }
  setState({
    song,
    cursor: clampCursor(song, nextCursor),
    undoStack,
    redoStack: [],
    anchor: opts.keepSelection ? s.anchor : null,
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
    undoStack: [],
    redoStack: [],
    savedChangeId: 0,
    status: filePath ? `Opened ${filePath}` : 'New song',
  });
}

export function markSaved(filePath: string) {
  setState({ filePath, savedChangeId: currentChangeId(), status: `Saved ${filePath}` });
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
