import { app, Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import { toAccelerator } from './accelerator';
import { NOTATION_STEPS, PANELS, readSavedView, sidebarShown } from '../shared/view';

/**
 * The native menu. Shortcuts are shown as labels only (registerAccelerator: false):
 * the renderer's keymap handles keys itself, so typing in a dialog's text field never
 * triggers a song command.
 */
export function buildMenu(win: BrowserWindow, recent: string[], keymap: unknown = {}, savedView?: unknown): Menu {
  const send = (cmd: string, arg?: unknown) => () => win.webContents.send('menu', cmd, arg);
  // Shortcuts the user changed (Help > Keyboard Shortcuts) replace the default labels.
  const changed = keymap && typeof keymap === 'object' ? (keymap as Record<string, unknown>) : {};
  const shown = (cmd: string, arg: unknown, fallback?: string) => {
    const id = `${cmd}|${JSON.stringify(arg ?? null)}`;
    if (!(id in changed)) return fallback ? toAccelerator(fallback.replace(/^CmdOrCtrl/, 'Ctrl')) ?? fallback : fallback;
    const keys = changed[id];
    return Array.isArray(keys) && typeof keys[0] === 'string' ? toAccelerator(keys[0]) : undefined;
  };
  const item = (label: string, cmd: string, accelerator?: string, arg?: unknown): MenuItemConstructorOptions => ({
    label,
    accelerator: shown(cmd, arg, accelerator),
    registerAccelerator: false,
    click: send(cmd, arg),
  });
  const sep: MenuItemConstructorOptions = { type: 'separator' };
  // Checkmarks show the layout last saved by the window (it saves every change to the settings).
  const view = readSavedView(savedView);
  const check = (label: string, cmd: string, checked: boolean, accelerator?: string, arg?: unknown): MenuItemConstructorOptions => ({
    ...item(label, cmd, accelerator, arg),
    type: 'checkbox',
    checked,
  });
  const radio = (label: string, cmd: string, checked: boolean, accelerator?: string, arg?: unknown): MenuItemConstructorOptions => ({
    ...item(label, cmd, accelerator, arg),
    type: 'radio',
    checked,
  });
  const p = view.panels;
  const mac = process.platform === 'darwin';

  const template: MenuItemConstructorOptions[] = [
    // macOS: the first menu is named after the app and holds About, Preferences and Quit.
    ...(mac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              sep,
              item('Preferences…', 'app.preferences', 'Ctrl+,'),
              sep,
              { role: 'services' },
              sep,
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              sep,
              { role: 'quit' },
            ],
          } as MenuItemConstructorOptions,
        ]
      : []),
    {
      label: 'File',
      submenu: [
        item('New Song', 'file.new', 'Ctrl+N'),
        item('Open…', 'file.open', 'Ctrl+O'),
        {
          label: 'Open Recent',
          submenu: recent.length
            ? recent.map((p) => ({ label: p.replace(/&/g, '&&'), click: send('file.openPath', p) }))
            : [{ label: '(empty)', enabled: false }],
        },
        item('Import Guitar Pro / TuxGuitar…', 'file.importGp', 'Ctrl+I'),
        sep,
        item('Save', 'file.save', 'Ctrl+S'),
        item('Save As…', 'file.saveAs', 'Ctrl+Shift+S'),
        sep,
        item('Export Guitar Pro…', 'file.exportGp'),
        item('Export MIDI…', 'file.exportMidi'),
        item('Export Text Tab…', 'file.exportAscii'),
        item('Export PDF…', 'file.exportPdf'),
        item('Print…', 'file.print', 'Ctrl+P'),
        sep,
        item('Song Properties…', 'song.properties', 'F5'),
        ...(mac ? [] : [sep, { label: 'Exit', role: 'quit' } as MenuItemConstructorOptions]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        item('Undo', 'edit.undo', 'Ctrl+Z'),
        item('Redo', 'edit.redo', 'Ctrl+Y'),
        sep,
        item('Cut', 'edit.cut', 'Ctrl+X'),
        item('Copy', 'edit.copy', 'Ctrl+C'),
        item('Copy as Text Tab', 'edit.copyAscii'),
        item('Paste', 'edit.paste', 'Ctrl+V'),
        item('Paste Insert', 'edit.pasteInsert', 'Ctrl+Shift+V'),
        item('Duplicate Selection', 'edit.duplicate', 'Ctrl+D'),
        sep,
        item('Select All', 'edit.selectAll', 'Ctrl+A'),
        item('Delete Notes', 'edit.delete', 'Delete'),
        item('Insert Beat Before the Cursor', 'edit.insertBeat', 'Insert'),
        item('Delete Beat', 'edit.deleteBeat', 'Ctrl+Delete'),
        sep,
        item('Transpose Up', 'edit.transposeUp', 'Ctrl+Shift+Up'),
        item('Transpose Down', 'edit.transposeDown', 'Ctrl+Shift+Down'),
        ...(mac ? [] : [item('Preferences…', 'app.preferences', 'Ctrl+,')]),
      ],
    },
    {
      label: 'Track',
      submenu: [
        item('Add Track…', 'track.add', 'Ctrl+Shift+Insert'),
        item('Track Properties / Tuning…', 'track.properties', 'F7'),
        item('Lyrics…', 'track.lyrics', 'Ctrl+Shift+L'),
        item('Duplicate Track', 'track.duplicate'),
        item('Delete Track', 'track.delete'),
        sep,
        item('Previous Track', 'track.prev', 'Ctrl+Up'),
        item('Next Track', 'track.next', 'Ctrl+Down'),
      ],
    },
    {
      label: 'Bar',
      submenu: [
        item('Bar Properties (time, key, tempo, repeats, section)…', 'bar.properties', 'F6'),
        sep,
        item('Insert Bar Before', 'bar.insert', 'Ctrl+Insert'),
        item('Append Bar', 'bar.append', 'Ctrl+Shift+Enter'),
        item('Delete Bar', 'bar.delete', 'Ctrl+Shift+Delete'),
        sep,
        item('Toggle Repeat Start', 'bar.repeatStart', 'Ctrl+Shift+R'),
        item('Toggle Repeat End', 'bar.repeatEnd', 'Ctrl+Alt+R'),
        item('Toggle Double Bar', 'bar.doubleBar'),
        item('Toggle Line Break', 'bar.lineBreak', 'Enter'),
        item('Toggle Keep on Line', 'bar.noBreak', 'Shift+Enter'),
        item('Swing (Shuffle) On / Off', 'bar.swing', 'Alt+S'),
        item('Section Marker…', 'bar.section', 'Shift+M'),
      ],
    },
    {
      label: 'Note',
      submenu: [
        item('Rest', 'note.rest', 'R'),
        item('Dotted', 'note.dot', '.'),
        item('Triplet', 'note.triplet', 'T'),
        item('Tuplet…', 'note.tuplet', 'Shift+T'),
        item('Grace Note', 'note.grace', 'Shift+G'),
        item('Grace Note on the Beat', 'note.graceOnBeat'),
        sep,
        item('Tie', 'note.tie', 'Shift+L'),
        item('Hammer-on / Pull-off', 'note.hammer', 'H'),
        item('Slide', 'note.slide', 'S'),
        item('Slide In (From Below / Above)', 'note.slideIn', 'I'),
        item('Bend…', 'note.bend', 'B'),
        item('Vibrato', 'note.vibrato', 'V'),
        item('Palm Mute', 'note.palmMute', 'P'),
        item('Let Ring', 'note.letRing', 'L'),
        item('Dead Note', 'note.dead', 'X'),
        item('Ghost Note', 'note.ghost', 'G'),
        item('Accent', 'note.accent', 'A'),
        item('Staccato', 'note.staccato', 'Shift+S'),
        item('Natural Harmonic', 'note.harmonic', 'N'),
        item('Pinch Harmonic', 'note.pinch', 'Shift+N'),
        item('Tap', 'note.tap', 'Shift+P'),
        sep,
        item('Text…', 'beat.text', 'Shift+X'),
        item('Chord and Diagram…', 'beat.chord', 'Shift+C'),
        item('Dynamics…', 'beat.dynamics', 'D'),
        item('Strum Down', 'beat.strumDown', 'Ctrl+Shift+D'),
        item('Strum Up', 'beat.strumUp', 'Ctrl+Shift+U'),
        item('Fermata', 'beat.fermata', 'Shift+F'),
        item('Crescendo', 'beat.crescendo', '<'),
        item('Decrescendo', 'beat.decrescendo', '>'),
        item('Volume Swell (Fade In)', 'beat.swell', 'Shift+W'),
        sep,
        item('Whammy Bar…', 'beat.whammy', 'W'),
        item('Rasgueado…', 'beat.rasgueado'),
        item('Fingering…', 'note.fingering', 'F'),
      ],
    },
    {
      label: 'Playback',
      submenu: [
        item('Play / Pause', 'play.toggle', 'Space'),
        item('Play From Cursor', 'play.fromCursor', 'Ctrl+Space'),
        item('Stop', 'play.stop', 'Esc'),
        item('Loop Selection', 'play.loop', 'Ctrl+L'),
        sep,
        item('Metronome', 'play.metronome', 'C'),
        item('Count-in', 'play.countIn', 'Ctrl+Shift+M'),
        item('Focus on Current Track', 'play.focus'),
        item('Speed Trainer…', 'play.trainer'),
        item('Hear Notes While Editing', 'play.preview', 'Ctrl+Shift+H'),
        sep,
        item('Reference Audio…', 'play.reference'),
        item('Sync Recording: Bar Starts Now', 'play.tapBar', 'Ctrl+T'),
      ],
    },
    {
      label: 'View',
      submenu: [
        item('Tab + Notation', 'view.staff', 'Alt+1', 'both'),
        item('Tab Only', 'view.staff', 'Alt+2', 'tab'),
        item('Notation Only', 'view.staff', 'Alt+3', 'score'),
        sep,
        radio('Page Layout (A4 Sheets)', 'view.layout', view.layout === 'page', 'Alt+4', 'page'),
        radio('Horizontal Layout', 'view.layout', view.layout === 'horizontal', 'Alt+5', 'horizontal'),
        {
          label: 'Pages Side by Side',
          submenu: [
            radio('One Page', 'view.pages', view.pages === 'one', undefined, 'one'),
            radio('Two Pages', 'view.pages', view.pages === 'two', undefined, 'two'),
            radio('As Many as Fit the Window', 'view.pages', view.pages === 'fit', undefined, 'fit'),
          ],
        },
        {
          label: 'Notation Size on the Page',
          submenu: [
            item('Smaller (More on a Page)', 'view.notationSmaller', 'Alt+-'),
            item('Larger', 'view.notationLarger', 'Alt+='),
            sep,
            ...NOTATION_STEPS.map((s) => radio(`${Math.round(s * 100)} %`, 'view.notation', Math.abs(view.notation - s) < 1e-6, undefined, s)),
          ],
        },
        sep,
        item('Show All Tracks', 'view.multiTrack', 'Alt+M'),
        item('Zoom In', 'view.zoomIn', 'Ctrl+='),
        item('Zoom Out', 'view.zoomOut', 'Ctrl+-'),
        item('Reset Zoom', 'view.zoomReset', 'Ctrl+0'),
        sep,
        {
          label: 'Panels',
          submenu: [
            check('Toolbar', 'view.toolbar', p.toolbar),
            check('Note Palette', 'view.palette', p.palette),
            check('Side Bar', 'view.sidebar', sidebarShown(p), 'Ctrl+B'),
            check('    Tracks', 'view.tracks', p.sidebar && p.tracks),
            check('    Sections', 'view.sections', p.sidebar && p.sections),
            check('Fretboard', 'view.fretboard', p.fretboard, 'Alt+F'),
            check('Mixer', 'view.mixer', p.mixer, 'Alt+X'),
            check('Status Bar', 'view.statusBar', p.statusBar),
            sep,
            item(PANELS.some((id) => p[id]) ? 'Hide All Panels' : 'Show Panels Again', 'view.hidePanels', 'Alt+Z'),
          ],
        },
        // Development only: Reload (Ctrl+R) would drop unsaved changes without asking.
        ...(app.isPackaged
          ? []
          : [sep, { label: 'Developer Tools', role: 'toggleDevTools' } as const, { label: 'Reload', role: 'reload' } as const]),
      ],
    },
    {
      label: 'Tools',
      submenu: [
        item('Tuner…', 'tools.tuner', 'Ctrl+Shift+T'),
        item('Chord Finder…', 'tools.chords'),
        item('Scale Finder / Fretboard Scale…', 'tools.scales'),
        item('Hide Fretboard Scale', 'tools.hideScale'),
      ],
    },
    {
      label: 'Help',
      submenu: [item('Find a Command…', 'app.palette', 'Ctrl+Shift+P'), item('Keyboard Shortcuts', 'help.shortcuts', 'F1')],
    },
  ];
  return Menu.buildFromTemplate(template);
}
