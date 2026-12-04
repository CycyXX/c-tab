import { useEffect } from 'react';
import * as cmd from '../editor/commands';
import * as clip from '../editor/clipboard';
import * as files from '../app/files';
import * as store from '../editor/store';
import { handleKeyDown } from '../app/keymap';
import { runCommand } from '../app/registry';
import { checkRecovery, openBytes, startAutosave, windowTitle } from '../app/files';
import { runtime } from '../app/runtime';
import { getState, isDirty, setState, useEditor } from '../editor/store';
import { setReverb } from '../engine/masterFx';
import { setHumanize } from '../engine/humanize';
import { ScoreArea } from './ScoreArea';
import { Palette, Toolbar } from './Toolbar';
import { Sidebar } from './Sidebar';
import { Fretboard } from './Fretboard';
import { StatusBar } from './StatusBar';
import { TrackDialog } from './dialogs/TrackDialog';
import { BarDialog } from './dialogs/BarDialog';
import {
  BendDialog,
  DynamicsDialog,
  NewSongDialog,
  PreferencesDialog,
  PrintDialog,
  RecoverDialog,
  ReferenceDialog,
  ShortcutsDialog,
  SongDialog,
  TextDialog,
  TupletDialog,
  loadReference,
} from './dialogs/MiscDialogs';

function Dialogs() {
  const d = useEditor((s) => s.dialog);
  if (!d) return null;
  switch (d.type) {
    case 'new':
      return <NewSongDialog />;
    case 'song':
      return <SongDialog />;
    case 'track':
      return <TrackDialog track={d.track} />;
    case 'bar':
      return <BarDialog />;
    case 'bend':
      return <BendDialog />;
    case 'text':
      return <TextDialog field={d.field} />;
    case 'dynamics':
      return <DynamicsDialog />;
    case 'tuplet':
      return <TupletDialog />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    case 'reference':
      return <ReferenceDialog />;
    case 'print':
      return <PrintDialog />;
    case 'recover':
      return <RecoverDialog json={d.json} />;
    case 'preferences':
      return <PreferencesDialog />;
  }
}

export function App() {
  const fretboard = useEditor((s) => s.view.fretboard);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown, true);
    const offMenu = window.ctab.onMenu((c, arg) => runCommand(c, arg));

    // Keep the window title and the "unsaved changes" flag in sync.
    let lastTitle = '';
    const unsub = useEditor.subscribe(() => {
      const title = windowTitle();
      if (title !== lastTitle) {
        lastTitle = title;
        window.ctab.setDirty(isDirty(), title);
      }
    });
    window.ctab.setDirty(false, windowTitle());
    const unsubPlay = useEditor.subscribe((s, p) => {
      if (s.play.playing !== p.play.playing) document.body.classList.toggle('playing', s.play.playing);
    });

    // Reload the reference recording whenever a song with one is opened.
    let refPath: string | undefined;
    const unsubRef = useEditor.subscribe((s) => {
      const p = s.song.reference?.path;
      if (p === refPath) return;
      refPath = p;
      if (p) void loadReference(p);
      else runtime.player?.setReference(null);
    });

    // Sound preferences. The SoundFont itself is loaded by the ScoreView (soundFont.ts).
    void window.ctab.getSettings().then((settings) => {
      if (settings.notePreview === false) setState({ play: { ...getState().play, preview: false } });
      if (typeof settings.reverb === 'number') setReverb(settings.reverb);
      if (settings.humanize === false) {
        setHumanize(false);
        // The first song may already have been sent to the synthesizer humanized.
        if (runtime.view?.api.score) runtime.view.api.loadMidiForScore();
      }
    });

    startAutosave();
    void checkRecovery();

    // Drag & drop of .ctab / Guitar Pro files.
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      void file.arrayBuffer().then((buf) => {
        if (isDirty() && !window.confirm('Discard unsaved changes?')) return;
        openBytes(window.ctab.pathForFile(file) || file.name, new Uint8Array(buf));
      });
    };
    const onDragOver = (e: DragEvent) => e.preventDefault();
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragover', onDragOver);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragover', onDragOver);
      offMenu();
      unsub();
      unsubRef();
      unsubPlay();
    };
  }, []);

  return (
    <div className="app">
      <Toolbar />
      <Palette />
      <div className="main">
        <Sidebar />
        <div className="center">
          <ScoreArea />
          {fretboard && <Fretboard />}
        </div>
      </div>
      <StatusBar />
      <Dialogs />
    </div>
  );
}

// Exposed for development automation (CTAB_EVAL scripts).
(window as unknown as { __ctab: unknown }).__ctab = { getState, runCommand, runtime, cmd, clip, files, store };
