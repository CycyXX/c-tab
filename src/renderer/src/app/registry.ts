import * as cmd from '../editor/commands';
import * as clip from '../editor/clipboard';
import { getState, redo, setState, undo, type DialogState, type ViewState } from '../editor/store';
import type { DurationValue, StaffView } from '../model/types';
import { NOTATION, stepNotation, toggleAllPanels, togglePanel, ZOOM, type PageMode, type PanelId, type Panels } from '../../../shared/view';
import * as files from './files';
import { runtime } from './runtime';

export interface CommandDef {
  label: string;
  group: string;
  run: (arg?: unknown) => void;
}

const open = (dialog: DialogState) => () => setState({ dialog });

function setView(p: Partial<ViewState>) {
  setState({ view: { ...getState().view, ...p } });
}

/** Panels open before "Hide all panels", brought back by running it again. */
let panelsBeforeHiding: Panels | null = null;

function panel(id: PanelId) {
  return () => {
    panelsBeforeHiding = null;
    setView({ panels: togglePanel(getState().view.panels, id) });
  };
}

function hideAllPanels() {
  const r = toggleAllPanels(getState().view.panels, panelsBeforeHiding);
  panelsBeforeHiding = r.before;
  setView({ panels: r.panels });
}

function setPlay(p: Partial<ReturnType<typeof getState>['play']>) {
  setState({ play: { ...getState().play, ...p } });
  runtime.player?.applyOptions();
}

const DUR_KEYS: DurationValue[] = [1, 2, 4, 8, 16, 32, 64];

/** Every action in the app, addressable by id from keys, menus and buttons. */
export const COMMANDS: Record<string, CommandDef> = {
  // File
  'file.new': { label: 'New song', group: 'File', run: open({ type: 'new' }) },
  'file.open': { label: 'Open', group: 'File', run: () => void files.fileOpen() },
  'file.openPath': { label: 'Open recent', group: 'File', run: (p) => void files.fileOpenPath(String(p)) },
  'file.importGp': { label: 'Import Guitar Pro / TuxGuitar', group: 'File', run: () => void files.importGuitarPro() },
  'file.save': { label: 'Save', group: 'File', run: () => void files.fileSave() },
  'file.saveAs': { label: 'Save as', group: 'File', run: () => void files.fileSave(true) },
  'file.saveAndClose': { label: 'Save and close', group: 'File', run: () => void files.saveAndClose() },
  'file.exportMidi': { label: 'Export MIDI', group: 'File', run: () => void files.exportMidiFile() },
  'file.exportGp': { label: 'Export Guitar Pro', group: 'File', run: () => void files.exportGuitarProFile() },
  'file.exportAscii': { label: 'Export text tab (ASCII)', group: 'File', run: () => void files.exportAsciiFile() },
  'file.exportPdf': { label: 'Export PDF', group: 'File', run: open({ type: 'print' }) },
  'file.print': { label: 'Print', group: 'File', run: open({ type: 'print' }) },
  'song.properties': { label: 'Song properties', group: 'File', run: open({ type: 'song' }) },
  'app.preferences': { label: 'Preferences', group: 'File', run: open({ type: 'preferences' }) },

  // Edit
  'edit.undo': { label: 'Undo', group: 'Edit', run: undo },
  'edit.redo': { label: 'Redo', group: 'Edit', run: redo },
  'edit.cut': { label: 'Cut', group: 'Edit', run: clip.cut },
  'edit.copy': { label: 'Copy', group: 'Edit', run: () => void clip.copy() },
  'edit.copyAscii': { label: 'Copy as text tab (ASCII)', group: 'Edit', run: () => void files.copyAsciiTab() },
  'edit.paste': { label: 'Paste (overwrite)', group: 'Edit', run: () => clip.paste(false) },
  'edit.pasteInsert': { label: 'Paste (insert)', group: 'Edit', run: () => clip.paste(true) },
  'edit.duplicate': { label: 'Duplicate selection / bar', group: 'Edit', run: clip.duplicate },
  'edit.selectAll': { label: 'Select all', group: 'Edit', run: cmd.selectAll },
  'edit.delete': { label: 'Delete note / selection', group: 'Edit', run: cmd.deleteNotes },
  'edit.deleteBeat': { label: 'Delete beat', group: 'Edit', run: cmd.deleteBeat },
  'edit.insertBeat': { label: 'Insert beat', group: 'Edit', run: cmd.insertBeat },
  'edit.transposeUp': { label: 'Transpose up a semitone', group: 'Edit', run: () => cmd.transpose(1) },
  'edit.transposeDown': { label: 'Transpose down a semitone', group: 'Edit', run: () => cmd.transpose(-1) },
  'edit.octaveUp': { label: 'Transpose up an octave', group: 'Edit', run: () => cmd.transpose(12) },
  'edit.octaveDown': { label: 'Transpose down an octave', group: 'Edit', run: () => cmd.transpose(-12) },
  'edit.escape': {
    label: 'Clear selection / stop',
    group: 'Edit',
    run: () => {
      if (getState().play.playing) runtime.player?.stop();
      else cmd.clearSelection();
    },
  },

  // Navigation
  'nav.left': { label: 'Previous beat', group: 'Navigate', run: () => cmd.moveBeat(-1) },
  'nav.right': { label: 'Next beat', group: 'Navigate', run: () => cmd.moveBeat(1) },
  'nav.up': { label: 'String up', group: 'Navigate', run: () => cmd.moveString(-1) },
  'nav.down': { label: 'String down', group: 'Navigate', run: () => cmd.moveString(1) },
  'nav.selLeft': { label: 'Extend selection left', group: 'Navigate', run: () => cmd.moveBeat(-1, true) },
  'nav.selRight': { label: 'Extend selection right', group: 'Navigate', run: () => cmd.moveBeat(1, true) },
  'nav.selBarLeft': { label: 'Extend selection a bar left', group: 'Navigate', run: () => cmd.moveBar(-1, true) },
  'nav.selBarRight': { label: 'Extend selection a bar right', group: 'Navigate', run: () => cmd.moveBar(1, true) },
  'nav.selUp': { label: 'Extend selection to track above', group: 'Navigate', run: () => extendTrack(-1) },
  'nav.selDown': { label: 'Extend selection to track below', group: 'Navigate', run: () => extendTrack(1) },
  'nav.barLeft': { label: 'Previous bar', group: 'Navigate', run: () => cmd.moveBar(-1) },
  'nav.barRight': { label: 'Next bar', group: 'Navigate', run: () => cmd.moveBar(1) },
  'nav.home': { label: 'Start of bar', group: 'Navigate', run: () => cmd.moveToBarEdge(false) },
  'nav.end': { label: 'End of bar', group: 'Navigate', run: () => cmd.moveToBarEdge(true) },
  'nav.songStart': { label: 'Start of song', group: 'Navigate', run: () => cmd.moveToSongEdge(false) },
  'nav.songEnd': { label: 'End of song', group: 'Navigate', run: () => cmd.moveToSongEdge(true) },
  'track.prev': { label: 'Previous track', group: 'Navigate', run: () => cmd.switchTrack(-1) },
  'track.next': { label: 'Next track', group: 'Navigate', run: () => cmd.switchTrack(1) },
  'nav.voice': { label: 'Switch voice 1 / 2', group: 'Navigate', run: cmd.toggleVoice },

  // Note entry
  'note.digit': { label: 'Enter fret (0–9; type two digits for 10+)', group: 'Notes', run: (d) => cmd.typeDigit(Number(d)) },
  'note.duration': {
    label: 'Set duration',
    group: 'Notes',
    run: (i) => cmd.setDuration(DUR_KEYS[Number(i)] ?? 8),
  },
  'note.longer': { label: 'Longer duration', group: 'Notes', run: cmd.durationLonger },
  'note.shorter': { label: 'Shorter duration', group: 'Notes', run: cmd.durationShorter },
  'note.dot': { label: 'Dotted', group: 'Notes', run: cmd.toggleDot },
  'note.triplet': { label: 'Triplet', group: 'Notes', run: cmd.toggleTriplet },
  'note.tuplet': { label: 'Tuplet…', group: 'Notes', run: open({ type: 'tuplet' }) },
  'note.rest': {
    label: 'Rest',
    group: 'Notes',
    run: () => {
      // Over a selection, R replaces whole bars: ask before notes are lost (rests are not).
      const { notes, bars } = cmd.notesUnderRests();
      const what = `${notes} note${notes > 1 ? 's' : ''}${bars > 1 ? ` in ${bars} bars` : ''}`;
      if (notes && !window.confirm(`Replace ${what} with rests?`)) return;
      cmd.toggleRest();
    },
  },
  'note.fillRests': { label: 'Fill bar with rests', group: 'Notes', run: cmd.fillBarWithRests },
  'note.stringUp': { label: 'Move note to higher string', group: 'Notes', run: () => cmd.moveNoteString(-1) },
  'note.stringDown': { label: 'Move note to lower string', group: 'Notes', run: () => cmd.moveNoteString(1) },

  // Effects
  'note.tie': { label: 'Tie', group: 'Effects', run: () => cmd.toggleNoteFlag('tie') },
  'note.grace': { label: 'Grace note (add before / make normal)', group: 'Effects', run: cmd.graceNote },
  'note.graceOnBeat': { label: 'Grace note on the beat / before the beat', group: 'Effects', run: cmd.toggleGraceOnBeat },
  'note.hammer': { label: 'Hammer-on / pull-off', group: 'Effects', run: () => cmd.toggleNoteFlag('hammer') },
  'note.slide': { label: 'Slide (press again to cycle type)', group: 'Effects', run: cmd.cycleSlide },
  'note.slideIn': { label: 'Slide in from below (press again: from above, then none)', group: 'Effects', run: cmd.cycleSlideIn },
  'note.bend': { label: 'Bend…', group: 'Effects', run: open({ type: 'bend' }) },
  'note.vibrato': { label: 'Vibrato', group: 'Effects', run: cmd.toggleVibrato },
  'note.wideVibrato': { label: 'Wide vibrato', group: 'Effects', run: cmd.toggleWideVibrato },
  'note.palmMute': { label: 'Palm mute', group: 'Effects', run: () => cmd.toggleNoteFlag('palmMute') },
  'note.letRing': { label: 'Let ring', group: 'Effects', run: () => cmd.toggleNoteFlag('letRing') },
  'note.dead': { label: 'Dead note', group: 'Effects', run: () => cmd.toggleNoteFlag('dead') },
  'note.ghost': { label: 'Ghost note', group: 'Effects', run: () => cmd.toggleNoteFlag('ghost') },
  'note.accent': { label: 'Accent', group: 'Effects', run: cmd.toggleAccent },
  'note.heavyAccent': { label: 'Heavy accent', group: 'Effects', run: cmd.toggleHeavyAccent },
  'note.staccato': { label: 'Staccato', group: 'Effects', run: () => cmd.toggleNoteFlag('staccato') },
  'note.harmonic': { label: 'Natural harmonic', group: 'Effects', run: () => cmd.toggleHarmonic('natural') },
  'note.pinch': { label: 'Pinch harmonic', group: 'Effects', run: () => cmd.toggleHarmonic('pinch') },
  'note.tap': { label: 'Tap (left hand)', group: 'Effects', run: () => cmd.toggleNoteFlag('tap') },
  'beat.text': { label: 'Text…', group: 'Effects', run: open({ type: 'text', field: 'text' }) },
  'beat.chord': { label: 'Chord and diagram…', group: 'Effects', run: open({ type: 'chord' }) },
  'beat.dynamics': { label: 'Dynamics…', group: 'Effects', run: open({ type: 'dynamics' }) },
  'beat.strumDown': { label: 'Strum down', group: 'Effects', run: () => cmd.toggleStrum('down') },
  'beat.strumUp': { label: 'Strum up', group: 'Effects', run: () => cmd.toggleStrum('up') },
  'beat.pickDown': { label: 'Downstroke', group: 'Effects', run: () => cmd.togglePick('down') },
  'beat.pickUp': { label: 'Upstroke', group: 'Effects', run: () => cmd.togglePick('up') },
  'beat.fermata': { label: 'Fermata', group: 'Effects', run: cmd.toggleFermata },
  'beat.whammy': { label: 'Whammy bar…', group: 'Effects', run: open({ type: 'whammy' }) },
  'beat.crescendo': { label: 'Crescendo', group: 'Effects', run: () => cmd.toggleHairpin('cresc') },
  'beat.decrescendo': { label: 'Decrescendo', group: 'Effects', run: () => cmd.toggleHairpin('dim') },
  'beat.swell': { label: 'Volume swell (fade in)', group: 'Effects', run: cmd.toggleFadeIn },
  'beat.rasgueado': { label: 'Rasgueado…', group: 'Effects', run: open({ type: 'rasgueado' }) },
  'note.fingering': { label: 'Fingering…', group: 'Effects', run: open({ type: 'fingering' }) },
  'beat.tremolo': { label: 'Tremolo picking', group: 'Effects', run: () => cmd.toggleTremolo(16) },

  // Bars
  'bar.properties': { label: 'Bar properties…', group: 'Bars', run: open({ type: 'bar' }) },
  'bar.insert': { label: 'Insert bar before', group: 'Bars', run: cmd.insertBarBefore },
  'bar.append': { label: 'Append bar', group: 'Bars', run: cmd.appendBar },
  'bar.delete': { label: 'Delete bar(s)', group: 'Bars', run: cmd.deleteBars },
  'bar.clear': { label: 'Clear bar(s)', group: 'Bars', run: cmd.clearBars },
  'bar.repeatStart': { label: 'Repeat start', group: 'Bars', run: cmd.toggleRepeatStart },
  'bar.repeatEnd': { label: 'Repeat end', group: 'Bars', run: cmd.toggleRepeatEnd },
  'bar.doubleBar': { label: 'Double bar line', group: 'Bars', run: cmd.toggleDoubleBar },
  'bar.lineBreak': { label: 'Line break (bar starts a new line)', group: 'Bars', run: cmd.toggleLineBreak },
  'bar.noBreak': { label: 'Keep on line (bar stays on the line of the bar before it)', group: 'Bars', run: cmd.toggleNoBreak },
  'bar.swing': { label: 'Swing (shuffle) on / off from this bar', group: 'Bars', run: cmd.toggleSwing },
  'bar.section': { label: 'Section marker…', group: 'Bars', run: open({ type: 'text', field: 'section' }) },

  // Tracks
  'track.add': { label: 'Add track…', group: 'Tracks', run: open({ type: 'track', track: null }) },
  'track.properties': {
    label: 'Track properties / tuning…',
    group: 'Tracks',
    run: () => setState({ dialog: { type: 'track', track: getState().cursor.track } }),
  },
  'track.lyrics': { label: 'Lyrics…', group: 'Tracks', run: open({ type: 'lyrics' }) },
  'track.duplicate': { label: 'Duplicate track', group: 'Tracks', run: () => cmd.duplicateTrack(getState().cursor.track) },
  'track.delete': {
    label: 'Delete track',
    group: 'Tracks',
    run: () => {
      const t = getState().song.tracks[getState().cursor.track];
      if (window.confirm(`Delete the track "${t.name}"?`)) cmd.deleteTrack(getState().cursor.track);
    },
  },

  // Playback
  'play.toggle': { label: 'Play / pause', group: 'Playback', run: () => runtime.player?.toggle() },
  'play.fromCursor': { label: 'Play from cursor', group: 'Playback', run: () => runtime.player?.playFromCursor() },
  'play.stop': { label: 'Stop', group: 'Playback', run: () => runtime.player?.stop() },
  'play.loop': {
    label: 'Loop selection',
    group: 'Playback',
    run: () => {
      const loop = !getState().play.loop;
      setPlay({ loop });
      if (loop) runtime.player?.applyLoopRange();
      else runtime.player?.clearLoopRange();
    },
  },
  'play.metronome': { label: 'Metronome', group: 'Playback', run: () => setPlay({ metronome: !getState().play.metronome }) },
  'play.countIn': { label: 'Count-in', group: 'Playback', run: () => setPlay({ countIn: !getState().play.countIn }) },
  'play.preview': {
    label: 'Hear notes while editing',
    group: 'Playback',
    run: () => {
      const preview = !getState().play.preview;
      setPlay({ preview });
      setState({ status: preview ? 'Notes play as you enter them' : 'Note preview off' });
      void window.ctab.getSettings().then((st) => window.ctab.setSettings({ ...st, notePreview: getState().play.preview }));
    },
  },
  'play.speed': { label: 'Playback speed', group: 'Playback', run: (v) => setPlay({ speed: Number(v) }) },
  'play.slower': {
    label: 'Slower',
    group: 'Playback',
    run: () => setPlay({ speed: Math.max(0.25, Math.round((getState().play.speed - 0.1) * 100) / 100) }),
  },
  'play.faster': {
    label: 'Faster',
    group: 'Playback',
    run: () => setPlay({ speed: Math.min(2, Math.round((getState().play.speed + 0.1) * 100) / 100) }),
  },
  'play.reference': { label: 'Reference audio…', group: 'Playback', run: open({ type: 'reference' }) },
  'play.tapBar': {
    label: 'Sync recording: a bar starts now (tap while playing)',
    group: 'Playback',
    run: () => runtime.player?.tapBar(),
  },
  'play.trainer': { label: 'Speed trainer…', group: 'Playback', run: open({ type: 'trainer' }) },
  'play.focus': {
    label: 'Focus on the current track (others quieter)',
    group: 'Playback',
    run: () => {
      const focus = !getState().play.focus;
      setPlay({ focus });
      setState({ status: focus ? 'Focus: the other tracks play quieter' : 'Focus off' });
    },
  },

  // View
  'view.staff': { label: 'Staff view', group: 'View', run: (v) => cmd.setStaffView((v as StaffView) ?? 'both') },
  'view.layout': { label: 'Layout', group: 'View', run: (v) => setView({ layout: v === 'horizontal' ? 'horizontal' : 'page' }) },
  'view.pages': {
    label: 'Pages side by side',
    group: 'View',
    // Choosing how pages are shown also switches to the page layout.
    run: (v) => setView({ layout: 'page', pages: v === 'two' || v === 'fit' ? (v as PageMode) : 'one' }),
  },
  'view.notation': {
    label: 'Notation size on the page',
    group: 'View',
    run: (v) => setNotation(typeof v === 'number' ? v : NOTATION.default),
  },
  'view.notationSmaller': { label: 'Smaller notation (more on a page)', group: 'View', run: () => setNotation(stepNotation(getState().view.notation, -1)) },
  'view.notationLarger': { label: 'Larger notation', group: 'View', run: () => setNotation(stepNotation(getState().view.notation, 1)) },
  'view.multiTrack': { label: 'Show all tracks', group: 'View', run: () => setView({ multiTrack: !getState().view.multiTrack }) },
  'view.zoomIn': { label: 'Zoom in', group: 'View', run: () => setView({ zoom: Math.min(ZOOM.max, round(getState().view.zoom + 0.1)) }) },
  'view.zoomOut': { label: 'Zoom out', group: 'View', run: () => setView({ zoom: Math.max(ZOOM.min, round(getState().view.zoom - 0.1)) }) },
  'view.zoomReset': { label: 'Reset zoom', group: 'View', run: () => setView({ zoom: 1 }) },
  'tools.tuner': { label: 'Tuner (microphone)', group: 'Tools', run: open({ type: 'tuner' }) },
  'tools.chords': { label: 'Chord finder', group: 'Tools', run: open({ type: 'finder', tab: 'chords' }) },
  'tools.scales': { label: 'Scale finder / fretboard scale', group: 'Tools', run: open({ type: 'finder', tab: 'scales' }) },
  'tools.hideScale': { label: 'Hide fretboard scale', group: 'Tools', run: () => setView({ scale: null }) },
  'view.mixer': { label: 'Show / hide mixer', group: 'View', run: panel('mixer') },
  'view.fretboard': { label: 'Show / hide fretboard', group: 'View', run: panel('fretboard') },
  'view.sidebar': { label: 'Show / hide side bar', group: 'View', run: panel('sidebar') },
  'view.tracks': { label: 'Show / hide tracks list', group: 'View', run: panel('tracks') },
  'view.sections': { label: 'Show / hide sections list', group: 'View', run: panel('sections') },
  'view.toolbar': { label: 'Show / hide toolbar', group: 'View', run: panel('toolbar') },
  'view.palette': { label: 'Show / hide note palette', group: 'View', run: panel('palette') },
  'view.statusBar': { label: 'Show / hide status bar', group: 'View', run: panel('statusBar') },
  'view.hidePanels': { label: 'Hide all panels / show them again', group: 'View', run: hideAllPanels },
  'help.shortcuts': { label: 'Keyboard shortcuts', group: 'Help', run: open({ type: 'shortcuts' }) },
  'app.palette': { label: 'Find a command', group: 'Help', run: open({ type: 'palette' }) },
};

const round = (n: number) => Math.round(n * 100) / 100;

/** Sets the size of the notes on the A4 sheets (the horizontal layout keeps its own size). */
function setNotation(size: number) {
  const notation = round(Math.min(NOTATION.max, Math.max(NOTATION.min, size)));
  setView({ notation });
  const page = getState().view.layout === 'page';
  setState({ status: `Notation size ${Math.round(notation * 100)} %${page ? '' : ' (used in the page layout)'}` });
}

function extendTrack(dir: 1 | -1) {
  const st = getState();
  const track = Math.max(0, Math.min(st.song.tracks.length - 1, st.cursor.track + dir));
  setState({ anchor: st.anchor ?? st.cursor, cursor: { ...st.cursor, track } });
  if (!st.view.multiTrack) setState({ view: { ...getState().view, multiTrack: true } });
}

export function runCommand(id: string, arg?: unknown) {
  const c = COMMANDS[id];
  if (!c) {
    console.warn('Unknown command', id);
    return;
  }
  c.run(arg);
}
