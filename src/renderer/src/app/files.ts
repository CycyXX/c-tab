import { Settings } from '@coderline/alphatab';
import { newSong, type NewTrackOptions } from '../model/factory';
import type { Song } from '../model/types';
import { getState, isDirty, loadDocument, markSaved, setState } from '../editor/store';
import { parseSong, serializeSong, suggestedFileName } from '../io/ctabFile';
import { exportMidi } from '../io/midiExport';
import { importScoreBytes } from '../engine/fromAlphaTab';

const bridge = () => window.ctab;
const decoder = new TextDecoder();

function confirmDiscard(): boolean {
  if (!isDirty()) return true;
  return window.confirm('The current song has unsaved changes. Discard them?');
}

export function fileNew(tracks?: NewTrackOptions[]): boolean {
  if (!confirmDiscard()) return false;
  loadDocument(newSong(tracks), null);
  return true;
}

export async function fileOpen() {
  if (!confirmDiscard()) return;
  const f = await bridge().openFile('song');
  if (f) openBytes(f.path, f.data);
}

export async function fileOpenPath(path: string) {
  if (!confirmDiscard()) return;
  const f = await bridge().readFile(path);
  if (!f) {
    window.alert(`Could not open ${path}`);
    return;
  }
  openBytes(f.path, f.data);
}

/** Opens .ctab files natively and anything else through the Guitar Pro importer. */
export function openBytes(path: string, data: Uint8Array) {
  try {
    if (/\.ctab$/i.test(path)) {
      loadDocument(parseSong(decoder.decode(data)), path);
      void bridge().addRecentFile(path);
    } else {
      const song = importScoreBytes(data, new Settings());
      loadDocument(song, null);
      setState({ status: `Imported ${path}` });
    }
  } catch (e) {
    window.alert(`Could not open the file:\n${(e as Error).message}`);
  }
}

export async function importGuitarPro() {
  if (!confirmDiscard()) return;
  const f = await bridge().openFile('guitarpro');
  if (f) openBytes(f.path, f.data);
}

export async function fileSave(saveAs = false): Promise<boolean> {
  const st = getState();
  const path = saveAs ? null : st.filePath;
  const saved = await bridge().saveFile({
    path,
    kind: 'song',
    suggestedName: suggestedFileName(st.song, 'ctab'),
    data: serializeSong(st.song),
  });
  if (!saved) return false;
  markSaved(saved);
  void bridge().addRecentFile(saved);
  void bridge().writeAutosave(null);
  return true;
}

export async function saveAndClose() {
  if (await fileSave()) bridge().closeNow();
}

export async function exportMidiFile() {
  const st = getState();
  const data = exportMidi(st.song);
  const saved = await bridge().saveFile({ path: null, kind: 'midi', suggestedName: suggestedFileName(st.song, 'mid'), data });
  if (saved) setState({ status: `Exported ${saved}` });
}

export function windowTitle(): string {
  const st = getState();
  const name = st.filePath ? st.filePath.split(/[\\/]/).pop() : `${st.song.meta.title || 'Untitled'} (unsaved)`;
  return `${isDirty(st) ? '• ' : ''}${name} — C-Tab`;
}

/** Periodic crash-recovery copy of the open song. */
export function startAutosave() {
  let lastSaved: Song | null = null;
  window.setInterval(() => {
    const st = getState();
    if (!isDirty(st) || st.song === lastSaved) return;
    lastSaved = st.song;
    void bridge().writeAutosave(JSON.stringify({ filePath: st.filePath, song: st.song }));
  }, 30_000);
}

export async function checkRecovery() {
  const json = await bridge().readAutosave();
  if (json) setState({ dialog: { type: 'recover', json } });
}

export function recover(json: string) {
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
