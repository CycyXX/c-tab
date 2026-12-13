import { Component, useEffect, type ReactNode } from 'react';
import * as cmd from '../editor/commands';
import * as clip from '../editor/clipboard';
import * as files from '../app/files';
import * as store from '../editor/store';
import { handleKeyDown, setKeymapOverrides, type KeymapOverrides } from '../app/keymap';
import { runCommand } from '../app/registry';
import { checkRecovery, openBytes, startAutosave, windowTitle } from '../app/files';
import { runtime } from '../app/runtime';
import { getState, isDirty, setState, useEditor } from '../editor/store';
import { setHumanize } from '../engine/humanize';
import { ScoreArea } from './ScoreArea';
import { BeatCounter } from './BeatCounter';
import { Palette, Toolbar } from './Toolbar';
import { Sidebar } from './Sidebar';
import { Fretboard } from './Fretboard';
import { StatusBar } from './StatusBar';
import { TrackDialog } from './dialogs/TrackDialog';
import { BarDialog } from './dialogs/BarDialog';
import { CommandPalette } from './dialogs/CommandPalette';
import { TrainerDialog } from './dialogs/TrainerDialog';
import { LyricsDialog } from './dialogs/LyricsDialog';
import { ChordDialog } from './dialogs/ChordDialog';
import { Mixer } from './Mixer';
import { TunerDialog } from './dialogs/TunerDialog';
import { FingeringDialog, RasgueadoDialog, WhammyDialog } from './dialogs/ExpressionDialogs';
import { FinderDialog } from './dialogs/FinderDialog';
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
  saveSetting,
} from './dialogs/MiscDialogs';
import { readSavedView, sidebarShown, type SavedView } from '../../../shared/view';
import type { ViewState } from '../editor/store';

/** The part of the view kept between sessions. */
function savedView(v: ViewState): SavedView {
  return { panels: v.panels, sidebarWidth: v.sidebarWidth, pages: v.pages, layout: v.layout, zoom: v.zoom, notation: v.notation };
}

/** Menu commands that still run while a dialog is open (the dialog's values could go stale otherwise). */
const MENU_DURING_DIALOG = new Set(['file.saveAndClose', 'file.openPath']);

function onMenuCommand(c: string, arg?: unknown) {
  const d = getState().dialog;
  if (d && !MENU_DURING_DIALOG.has(c)) {
    setState({ status: 'Close the dialog first' });
    return;
  }
  // A file opened from Explorer replaces the song the dialog was about. The recovery prompt
  // stays: recovering then asks before replacing the opened file.
  if (d && c === 'file.openPath' && d.type !== 'recover') setState({ dialog: null });
  runCommand(c, arg);
}

/** Shows an error in a part of the window instead of leaving the whole window blank. */
class ErrorBoundary extends Component<{ children: ReactNode; onReset?: () => void; label: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error(`[C-Tab] ${this.props.label} failed`, error);
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="error-box" role="alert">
        <p>
          {this.props.label} ran into a problem: {error.message}
        </p>
        <button
          onClick={() => {
            this.setState({ error: null });
            this.props.onReset?.();
          }}
        >
          OK
        </button>
      </div>
    );
  }
}

function Dialogs() {
  const d = useEditor((s) => s.dialog);
  if (!d) return null;
  return (
    <ErrorBoundary label="The dialog" onReset={() => setState({ dialog: null })}>
      <DialogFor d={d} />
    </ErrorBoundary>
  );
}

function DialogFor({ d }: { d: NonNullable<ReturnType<typeof getState>['dialog']> }) {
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
    case 'chord':
      return <ChordDialog />;
    case 'tuner':
      return <TunerDialog />;
    case 'whammy':
      return <WhammyDialog />;
    case 'rasgueado':
      return <RasgueadoDialog />;
    case 'fingering':
      return <FingeringDialog />;
    case 'finder':
      return <FinderDialog tab={d.tab} />;
    case 'dynamics':
      return <DynamicsDialog />;
    case 'tuplet':
      return <TupletDialog />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    case 'palette':
      return <CommandPalette />;
    case 'trainer':
      return <TrainerDialog />;
    case 'lyrics':
      return <LyricsDialog />;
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
  const panels = useEditor((s) => s.view.panels);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown, true);
    const offMenu = window.ctab.onMenu(onMenuCommand);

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

    // The window layout (panels, page view, zoom) is saved shortly after each change; the
    // View menu shows its checkmarks from the saved copy.
    let savedJson = '';
    let saveTimer = 0;
    const unsubView = useEditor.subscribe((s, p) => {
      if (s.view === p.view) return;
      const json = JSON.stringify(savedView(s.view));
      if (json === savedJson) return;
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        savedJson = json;
        void saveSetting('view', JSON.parse(json));
      }, 300);
    });

    // Sound preferences. The SoundFont itself is loaded by the ScoreView (soundFont.ts).
    void window.ctab.getSettings().then((settings) => {
      if (settings.view) {
        const v = readSavedView(settings.view);
        savedJson = JSON.stringify(v);
        setState({ view: { ...getState().view, ...v } });
      }
      setKeymapOverrides(settings.keymap as KeymapOverrides | undefined);
      if (settings.notePreview === false) setState({ play: { ...getState().play, preview: false } });
      const tr = settings.trainer as { from?: unknown; to?: unknown; step?: unknown } | undefined;
      if (tr && typeof tr.from === 'number' && typeof tr.to === 'number' && typeof tr.step === 'number') {
        const trainer = { on: false, from: tr.from, to: tr.to, step: tr.step };
        if ([trainer.from, trainer.to, trainer.step].every((v) => v > 0 && v <= 2)) setState({ play: { ...getState().play, trainer } });
      }
      if (settings.humanize === false) {
        setHumanize(false);
        // The first song may already have been sent to the synthesizer humanized.
        if (runtime.view?.api.score) runtime.view.api.loadMidiForScore();
      }
    });

    const stopAutosave = startAutosave();
    void checkRecovery();

    // Drag & drop of .ctab, Guitar Pro and TuxGuitar files.
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      void file.arrayBuffer().then((buf) => {
        if (isDirty() && !window.confirm('Discard unsaved changes?')) return;
        void openBytes(window.ctab.pathForFile(file) || file.name, new Uint8Array(buf));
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
      stopAutosave();
      unsub();
      unsubRef();
      unsubPlay();
      unsubView();
      clearTimeout(saveTimer);
    };
  }, []);

  return (
    <ErrorBoundary label="C-Tab">
      <div className="app">
        {panels.toolbar && <Toolbar />}
        {panels.palette && <Palette />}
        <div className="main">
          {sidebarShown(panels) && <Sidebar />}
          <div className="center">
            <ScoreArea />
            <BeatCounter />
            {panels.mixer && <Mixer />}
            {panels.fretboard && <Fretboard />}
          </div>
        </div>
        {panels.statusBar && <StatusBar />}
        <Dialogs />
      </div>
    </ErrorBoundary>
  );
}

// Exposed for development automation (CTAB_EVAL scripts).
(window as unknown as { __ctab: unknown }).__ctab = { getState, runCommand, runtime, cmd, clip, files, store };
