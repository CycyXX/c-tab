import { getState } from '../editor/store';
import { runCommand } from './registry';

export interface Binding {
  keys: string;
  command: string;
  arg?: unknown;
}

/**
 * The keyboard map (Guitar Pro–style). Keys are written as "Ctrl+Shift+Alt+Key".
 * Letters use the character on the key (works with QWERTZ/AZERTY), digits use the
 * physical key so Shift+digit still works on Swiss/German layouts.
 */
export const BINDINGS: Binding[] = [
  // Navigation
  { keys: 'ArrowLeft', command: 'nav.left' },
  { keys: 'ArrowRight', command: 'nav.right' },
  { keys: 'ArrowUp', command: 'nav.up' },
  { keys: 'ArrowDown', command: 'nav.down' },
  { keys: 'Shift+ArrowLeft', command: 'nav.selLeft' },
  { keys: 'Shift+ArrowRight', command: 'nav.selRight' },
  { keys: 'Ctrl+Shift+ArrowLeft', command: 'nav.selBarLeft' },
  { keys: 'Ctrl+Shift+ArrowRight', command: 'nav.selBarRight' },
  { keys: 'Shift+ArrowUp', command: 'nav.selUp' },
  { keys: 'Shift+ArrowDown', command: 'nav.selDown' },
  { keys: 'Ctrl+ArrowLeft', command: 'nav.barLeft' },
  { keys: 'Ctrl+ArrowRight', command: 'nav.barRight' },
  { keys: 'Ctrl+ArrowUp', command: 'track.prev' },
  { keys: 'Ctrl+ArrowDown', command: 'track.next' },
  { keys: 'Home', command: 'nav.home' },
  { keys: 'End', command: 'nav.end' },
  { keys: 'Ctrl+Home', command: 'nav.songStart' },
  { keys: 'Ctrl+End', command: 'nav.songEnd' },
  { keys: 'Alt+V', command: 'nav.voice' },

  // Notes and durations
  ...Array.from({ length: 10 }, (_, d) => ({ keys: String(d), command: 'note.digit', arg: d })),
  ...Array.from({ length: 7 }, (_, i) => ({ keys: `Ctrl+${i + 1}`, command: 'note.duration', arg: i })),
  { keys: '+', command: 'note.longer' },
  { keys: '-', command: 'note.shorter' },
  { keys: '.', command: 'note.dot' },
  { keys: 'T', command: 'note.triplet' },
  { keys: 'Shift+T', command: 'note.tuplet' },
  { keys: 'R', command: 'note.rest' },
  { keys: 'Shift+R', command: 'note.fillRests' },
  { keys: 'Alt+ArrowUp', command: 'note.stringUp' },
  { keys: 'Alt+ArrowDown', command: 'note.stringDown' },
  { keys: 'Ctrl+Shift+ArrowUp', command: 'edit.transposeUp' },
  { keys: 'Ctrl+Shift+ArrowDown', command: 'edit.transposeDown' },
  { keys: 'Shift+PageUp', command: 'edit.octaveUp' },
  { keys: 'Shift+PageDown', command: 'edit.octaveDown' },

  // Effects
  { keys: 'Shift+L', command: 'note.tie' },
  { keys: 'H', command: 'note.hammer' },
  { keys: 'S', command: 'note.slide' },
  { keys: 'B', command: 'note.bend' },
  { keys: 'V', command: 'note.vibrato' },
  { keys: 'Shift+V', command: 'note.wideVibrato' },
  { keys: 'P', command: 'note.palmMute' },
  { keys: 'L', command: 'note.letRing' },
  { keys: 'X', command: 'note.dead' },
  { keys: 'G', command: 'note.ghost' },
  { keys: 'A', command: 'note.accent' },
  { keys: 'Shift+A', command: 'note.heavyAccent' },
  { keys: 'Shift+S', command: 'note.staccato' },
  { keys: 'N', command: 'note.harmonic' },
  { keys: 'Shift+N', command: 'note.pinch' },
  { keys: 'Shift+P', command: 'note.tap' },
  { keys: 'Shift+X', command: 'beat.text' },
  { keys: 'Shift+C', command: 'beat.chord' },
  { keys: 'D', command: 'beat.dynamics' },
  { keys: 'Ctrl+Shift+D', command: 'beat.strumDown' },
  { keys: 'Ctrl+Shift+U', command: 'beat.strumUp' },
  { keys: 'U', command: 'beat.pickUp' },
  { keys: 'Shift+U', command: 'beat.pickDown' },
  { keys: 'Shift+O', command: 'beat.tremolo' },

  // Editing
  { keys: 'Delete', command: 'edit.delete' },
  { keys: 'Backspace', command: 'edit.delete' },
  { keys: 'Ctrl+Delete', command: 'edit.deleteBeat' },
  { keys: 'Insert', command: 'edit.insertBeat' },
  { keys: 'Ctrl+Z', command: 'edit.undo' },
  { keys: 'Ctrl+Y', command: 'edit.redo' },
  { keys: 'Ctrl+Shift+Z', command: 'edit.redo' },
  { keys: 'Ctrl+C', command: 'edit.copy' },
  { keys: 'Ctrl+X', command: 'edit.cut' },
  { keys: 'Ctrl+V', command: 'edit.paste' },
  { keys: 'Ctrl+Shift+V', command: 'edit.pasteInsert' },
  { keys: 'Ctrl+D', command: 'edit.duplicate' },
  { keys: 'Ctrl+A', command: 'edit.selectAll' },
  { keys: 'Escape', command: 'edit.escape' },

  // Bars
  { keys: 'F6', command: 'bar.properties' },
  { keys: 'Ctrl+Insert', command: 'bar.insert' },
  { keys: 'Ctrl+Shift+Enter', command: 'bar.append' },
  { keys: 'Enter', command: 'bar.lineBreak' },
  { keys: 'Ctrl+Shift+Delete', command: 'bar.delete' },
  { keys: 'Ctrl+Shift+R', command: 'bar.repeatStart' },
  { keys: 'Ctrl+Alt+R', command: 'bar.repeatEnd' },
  { keys: 'Shift+M', command: 'bar.section' },

  // Tracks
  { keys: 'F7', command: 'track.properties' },
  { keys: 'Ctrl+Shift+Insert', command: 'track.add' },

  // Playback
  { keys: 'Space', command: 'play.toggle' },
  { keys: 'Ctrl+Space', command: 'play.fromCursor' },
  { keys: 'Ctrl+L', command: 'play.loop' },
  { keys: 'C', command: 'play.metronome' },
  { keys: 'Ctrl+M', command: 'play.metronome' },
  { keys: 'Ctrl+Shift+M', command: 'play.countIn' },
  { keys: 'Ctrl+Shift+H', command: 'play.preview' },
  { keys: 'F8', command: 'play.slower' },
  { keys: 'F9', command: 'play.faster' },

  // File / view
  { keys: 'Ctrl+N', command: 'file.new' },
  { keys: 'Ctrl+O', command: 'file.open' },
  { keys: 'Ctrl+I', command: 'file.importGp' },
  { keys: 'Ctrl+S', command: 'file.save' },
  { keys: 'Ctrl+Shift+S', command: 'file.saveAs' },
  { keys: 'Ctrl+P', command: 'file.print' },
  { keys: 'F5', command: 'song.properties' },
  { keys: 'Ctrl+,', command: 'app.preferences' },
  { keys: 'F1', command: 'help.shortcuts' },
  { keys: '?', command: 'help.shortcuts' },
  { keys: 'Alt+1', command: 'view.staff', arg: 'both' },
  { keys: 'Alt+2', command: 'view.staff', arg: 'tab' },
  { keys: 'Alt+3', command: 'view.staff', arg: 'score' },
  { keys: 'Alt+4', command: 'view.layout', arg: 'page' },
  { keys: 'Alt+5', command: 'view.layout', arg: 'horizontal' },
  { keys: 'Alt+M', command: 'view.multiTrack' },
  { keys: 'Alt+F', command: 'view.fretboard' },
  { keys: 'Ctrl+=', command: 'view.zoomIn' },
  { keys: 'Ctrl++', command: 'view.zoomIn' },
  { keys: 'Ctrl+-', command: 'view.zoomOut' },
  { keys: 'Ctrl+0', command: 'view.zoomReset' },
];

const byKeys = new Map(BINDINGS.map((b) => [b.keys, b]));

/** Converts a keyboard event into the "Ctrl+Shift+Alt+Key" form used above. */
export function eventToKeys(e: KeyboardEvent): string | null {
  let key: string;
  const code = e.code;
  if (/^Digit\d$/.test(code)) key = code.slice(5);
  else if (/^Numpad\d$/.test(code)) key = code.slice(6);
  else if (code === 'NumpadAdd') key = '+';
  else if (code === 'NumpadSubtract') key = '-';
  else if (code === 'NumpadDecimal') key = '.';
  else if (code === 'Space') key = 'Space';
  else if (e.key.length === 1) key = e.key.toUpperCase();
  else key = e.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(key)) return null;
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push('Ctrl');
  // Shift is part of a symbol like "+" or "?" already; only add it for letters/named keys.
  const symbol = key.length === 1 && !/[A-Z0-9]/.test(key);
  if (e.shiftKey && !symbol) mods.push('Shift');
  if (e.altKey) mods.push('Alt');
  return [...mods, key].join('+');
}

function isTextInput(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export function handleKeyDown(e: KeyboardEvent) {
  if (getState().dialog) return;
  if (isTextInput(e.target)) return;
  const keys = eventToKeys(e);
  if (!keys) return;
  // Ctrl+Shift++ arrives as "Ctrl++" on many layouts; try with and without Shift.
  const b = byKeys.get(keys) ?? (e.shiftKey ? byKeys.get(keys.replace('Shift+', '')) : undefined);
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  runCommand(b.command, b.arg);
}

/** Shortcut label for a command (first binding), for menus and tooltips. */
export function shortcutFor(command: string, arg?: unknown): string | undefined {
  return BINDINGS.find((b) => b.command === command && (arg === undefined || b.arg === arg))?.keys;
}
