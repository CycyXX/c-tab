import { Settings } from '@coderline/alphatab';
import { newSong, type NewTrackOptions } from '../model/factory';
import type { Song } from '../model/types';
import { currentChangeId, getState, isDirty, loadDocument, markSaved, setState } from '../editor/store';
import { parseSong, serializeSong, suggestedFileName } from '../io/ctabFile';
import { exportMidi } from '../io/midiExport';
import { exportGuitarPro } from '../io/gpExport';
import { asciiTab } from '../io/asciiTab';
import { selectionRange } from '../editor/selection';
import type { FileKind } from '../../../shared/ipc';
import { importScoreBytes } from '../engine/fromAlphaTab';
import { importTuxGuitar } from '../io/tuxGuitarScore';

const bridge = () => window.ctab;
const decoder = new TextDecoder();

function confirmDiscard(): boolean {
  if (!isDirty()) return true;
  return window.confirm('The current song has unsaved changes. Discard them?');
}

/** Replaces the open song. Its crash-recovery copy is no longer wanted. */
function replaceDocument(song: Song, path: string | null) {
  loadDocument(song, path);
  void bridge().writeAutosave(null);
}

export function fileNew(tracks?: NewTrackOptions[]): boolean {
  if (!confirmDiscard()) return false;
  replaceDocument(newSong(tracks), null);
  return true;
}

export async function fileOpen() {
  if (!confirmDiscard()) return;
  const f = await bridge().openFile('song');
  if (f) await openBytes(f.path, f.data);
}

export async function fileOpenPath(path: string) {
  if (!confirmDiscard()) return;
  const f = await bridge().readFile(path);
  if (!f) {
    window.alert(`Could not open ${path}`);
    return;
  }
  await openBytes(f.path, f.data);
}

/** Opens .ctab files natively, .tg files through the TuxGuitar importer and anything else through alphaTab's. */
export async function openBytes(path: string, data: Uint8Array) {
  try {
    if (/\.ctab$/i.test(path)) {
      replaceDocument(parseSong(decoder.decode(data)), path);
      void bridge().addRecentFile(path);
    } else {
      const warnings: string[] = [];
      const song = /\.tg$/i.test(path)
        ? await importTuxGuitar(data, new Settings(), warnings)
        : importScoreBytes(data, new Settings(), warnings);
      replaceDocument(song, null);
      setState({ status: `Imported ${path}` });
      if (warnings.length) window.alert(`Imported with changes:\n\n${warnings.join('\n')}`);
    }
  } catch (e) {
    window.alert(`Could not open the file:\n${(e as Error).message}`);
  }
}

export async function importGuitarPro() {
  if (!confirmDiscard()) return;
  const f = await bridge().openFile('guitarpro');
  if (f) await openBytes(f.path, f.data);
}

let saving = false;

export async function fileSave(saveAs = false): Promise<boolean> {
  // A second Ctrl+S while the first write is still running would race on the same file.
  if (saving) return false;
  const st = getState();
  const path = saveAs ? null : st.filePath;
  // Taken now: edits made while the file is written are not in it.
  const changeId = currentChangeId(st);
  saving = true;
  let saved: string | null;
  try {
    saved = await bridge().saveFile({
      path,
      kind: 'song',
      suggestedName: suggestedFileName(st.song, 'ctab'),
      data: serializeSong(st.song),
    });
  } catch (e) {
    window.alert(`Could not save the song:\n${errorText(e)}`);
    setState({ status: 'Save failed' });
    return false;
  } finally {
    saving = false;
  }
  if (!saved) return false;
  markSaved(saved, changeId);
  void bridge().addRecentFile(saved);
  if (!isDirty()) void bridge().writeAutosave(null);
  return true;
}

/** The message of an error from the main process, without Electron's IPC prefix. */
function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
}

export async function saveAndClose() {
  if (await fileSave()) bridge().closeNow();
}

/** Asks where to save an exported file and writes it; false when cancelled or failed. */
async function exportFile(kind: FileKind, ext: string, what: string, make: (song: Song) => Uint8Array | string) {
  const st = getState();
  try {
    const data = make(st.song);
    const saved = await bridge().saveFile({ path: null, kind, suggestedName: suggestedFileName(st.song, ext), data });
    if (saved) setState({ status: `Exported ${saved}` });
  } catch (e) {
    window.alert(`Could not export the ${what}:\n${errorText(e)}`);
  }
}

export const exportMidiFile = () => exportFile('midi', 'mid', 'MIDI file', exportMidi);
export const exportGuitarProFile = () => exportFile('gp', 'gp', 'Guitar Pro file', exportGuitarPro);
// Windows line ends, so Notepad and forum text boxes keep the lines.
export const exportAsciiFile = () => exportFile('text', 'txt', 'text tab', (song) => asciiTab(song).replace(/\n/g, '\r\n'));

/** Copies the selected bars (or the bar at the cursor) of the selected tracks as text tab. */
export async function copyAsciiTab() {
  const st = getState();
  const r = selectionRange(st);
  const bars: [number, number] = r ? [r.start.bar, r.end.bar] : [st.cursor.bar, st.cursor.bar];
  const tracks = r ? Array.from({ length: r.track1 - r.track0 + 1 }, (_, i) => r.track0 + i) : [st.cursor.track];
  try {
    await navigator.clipboard.writeText(asciiTab(st.song, { tracks, bars, header: false }));
    const n = bars[1] - bars[0] + 1;
    setState({ status: `Copied ${n} bar${n > 1 ? 's' : ''} as text tab` });
  } catch (e) {
    setState({ status: `Could not copy: ${errorText(e)}` });
  }
}

export function windowTitle(): string {
  const st = getState();
  const name = st.filePath ? st.filePath.split(/[\\/]/).pop() : `${st.song.meta.title || 'Untitled'} (unsaved)`;
  return `${isDirty(st) ? '• ' : ''}${name} — C-Tab`;
}

/** Periodic crash-recovery copy of the open song. Returns a function that stops it. */
export function startAutosave(): () => void {
  let lastSaved: Song | null = null;
  const timer = window.setInterval(() => {
    const st = getState();
    if (!isDirty(st) || st.song === lastSaved) return;
    lastSaved = st.song;
    void bridge().writeAutosave(JSON.stringify({ filePath: st.filePath, song: st.song }));
  }, 30_000);
  return () => window.clearInterval(timer);
}

export async function checkRecovery() {
  const json = await bridge().readAutosave();
  if (json) setState({ dialog: { type: 'recover', json } });
}

export function recover(json: string) {
  // A song opened while the recovery prompt was up (e.g. double-clicked in Explorer).
  const st = getState();
  if ((st.filePath || isDirty(st)) && !window.confirm('Replace the song that is open now with the recovered changes?')) return;
  try {
    const data = JSON.parse(json) as { filePath: string | null; song: Song };
    const song = parseSong(JSON.stringify(data.song));
    loadDocument(song, data.filePath);
    // Mark as modified so the user saves it.
    setState({ savedChangeId: -1, status: 'Recovered unsaved changes' });
  } catch (e) {
    window.alert(`Recovery failed: ${(e as Error).message}`);
  }
}
