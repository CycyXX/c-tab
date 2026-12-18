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
export const DEFAULT_BINDINGS: Binding[] = [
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
  { keys: 'Shift+G', command: 'note.grace' },
  { keys: 'H', command: 'note.hammer' },
  { keys: 'S', command: 'note.slide' },
  { keys: 'I', command: 'note.slideIn' },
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
  { keys: 'Shift+F', command: 'beat.fermata' },
  { keys: 'W', command: 'beat.whammy' },
  { keys: 'Shift+W', command: 'beat.swell' },
  { keys: '<', command: 'beat.crescendo' },
  { keys: '>', command: 'beat.decrescendo' },
  { keys: 'F', command: 'note.fingering' },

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
  { keys: 'Shift+Enter', command: 'bar.noBreak' },
  { keys: 'Ctrl+Shift+Delete', command: 'bar.delete' },
  { keys: 'Ctrl+Shift+R', command: 'bar.repeatStart' },
  { keys: 'Ctrl+Alt+R', command: 'bar.repeatEnd' },
  { keys: 'Shift+M', command: 'bar.section' },

  // Tracks
  { keys: 'Ctrl+Shift+L', command: 'track.lyrics' },
  { keys: 'F7', command: 'track.properties' },
  { keys: 'Ctrl+Shift+P', command: 'app.palette' },
  { keys: 'Ctrl+Shift+Insert', command: 'track.add' },

  // Playback
  { keys: 'Space', command: 'play.toggle' },
  { keys: 'Ctrl+Space', command: 'play.fromCursor' },
  { keys: 'Ctrl+L', command: 'play.loop' },
  { keys: 'Ctrl+T', command: 'play.tapBar' },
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
  { keys: 'Alt+S', command: 'bar.swing' },
  { keys: 'Alt+X', command: 'view.mixer' },
  { keys: 'Ctrl+B', command: 'view.sidebar' },
  { keys: 'Alt+Z', command: 'view.hidePanels' },
  { keys: 'Ctrl+Shift+T', command: 'tools.tuner' },
  { keys: 'Ctrl+=', command: 'view.zoomIn' },
  { keys: 'Ctrl++', command: 'view.zoomIn' },
  { keys: 'Ctrl+-', command: 'view.zoomOut' },
  { keys: 'Ctrl+0', command: 'view.zoomReset' },
  { keys: 'Alt+-', command: 'view.notationSmaller' },
  { keys: 'Alt+=', command: 'view.notationLarger' },
  { keys: 'Alt++', command: 'view.notationLarger' },
];

/** Identifies a binding's action: a command and its argument. */
export const bindingId = (command: string, arg?: unknown) => `${command}|${JSON.stringify(arg ?? null)}`;

/** The user's changes: binding id -> its keys ([] = no shortcut). Stored in the settings. */
export type KeymapOverrides = Record<string, string[]>;

/** Commands whose keys cannot be changed (fret digits are typed). */
export const FIXED_COMMANDS = new Set(['note.digit']);

/** The keys in effect: the defaults with the user's changes. */
export let BINDINGS: Binding[] = DEFAULT_BINDINGS;
let byKeys = new Map<string, Binding>();
/** Symbol keys that have a binding, such as "+" and "?". */
let BOUND_SYMBOLS = new Set<string>();

/** The key without its modifiers: "Ctrl++" → "+", "+" → "+". */
const lastKey = (keys: string) => (keys.length <= 1 ? keys : keys.slice(keys.lastIndexOf('+', keys.length - 2) + 1));

function rebuild() {
  byKeys = new Map(BINDINGS.map((b) => [b.keys, b]));
  BOUND_SYMBOLS = new Set(BINDINGS.map((b) => lastKey(b.keys)).filter((k) => k.length === 1 && !/[A-Z0-9]/.test(k)));
}
rebuild();

/**
 * Applies the user's shortcut changes. A key given to a command is taken from any default
 * binding that had it, so one key never runs two commands.
 */
export function setKeymapOverrides(overrides: KeymapOverrides | null | undefined) {
  const o = overrides && typeof overrides === 'object' ? overrides : {};
  // Keys of fixed commands (the fret digits) cannot be given to another command.
  const claimed = new Set<string>(DEFAULT_BINDINGS.filter((b) => FIXED_COMMANDS.has(b.command)).map((b) => b.keys));
  const added: Binding[] = [];
  for (const [id, keys] of Object.entries(o)) {
    if (!Array.isArray(keys)) continue;
    const sep = id.indexOf('|');
    const command = id.slice(0, sep);
    if (FIXED_COMMANDS.has(command)) continue;
    let arg: unknown;
    try {
      arg = JSON.parse(id.slice(sep + 1)) ?? undefined;
    } catch {
      continue;
    }
    for (const k of keys) {
      if (typeof k !== 'string' || !k || claimed.has(k)) continue;
      claimed.add(k);
      added.push(arg === undefined ? { keys: k, command } : { keys: k, command, arg });
    }
  }
  const kept = DEFAULT_BINDINGS.filter(
    (b) => FIXED_COMMANDS.has(b.command) || (!(bindingId(b.command, b.arg) in o) && !claimed.has(b.keys)),
  );
  BINDINGS = [...kept, ...added];
  rebuild();
}

/** The keys that run a command (with this argument), in the order they are listed. */
export function bindingsFor(command: string, arg?: unknown): string[] {
  const id = bindingId(command, arg);
  return BINDINGS.filter((b) => bindingId(b.command, b.arg) === id).map((b) => b.keys);
}

/** Converts a keyboard event into the "Ctrl+Shift+Alt+Key" form used above. */
export function eventToKeys(e: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): string | null {
  let key: string;
  const code = e.code;
  // A shifted digit key that types a bound symbol is that symbol ("+" is Shift+1 on Swiss
  // layouts); otherwise the physical digit, which also works on AZERTY.
  if (/^Digit\d$/.test(code)) key = e.shiftKey && BOUND_SYMBOLS.has(e.key) ? e.key : code.slice(5);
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

/**
 * The binding for a key combination. Symbol keys that need Shift on some layouts ("Ctrl+Shift++"
 * for "Ctrl++") also match without Shift; letters and named keys never do, so an unbound
 * Shift+H does not run H.
 */
export function findBinding(keys: string): Binding | undefined {
  const b = byKeys.get(keys);
  if (b) return b;
  const key = lastKey(keys);
  // Digits too: on AZERTY layouts the digits themselves need Shift.
  const symbolOrDigit = key.length === 1 && !/[A-Z]/.test(key);
  return symbolOrDigit && keys.includes('Shift+') ? byKeys.get(keys.replace('Shift+', '')) : undefined;
}

/** Commands that may repeat while the key is held down (moving, transposing, zooming). */
const REPEATABLE = /^(nav\.|edit\.(undo|redo|transpose|octave|delete|deleteBeat|insertBeat)|note\.(longer|shorter|stringUp|stringDown)|view\.(zoom|notation)|play\.(slower|faster))/;

const NATIVE_EDIT: Record<string, 'copy' | 'cut' | 'paste' | 'selectAll' | 'undo' | 'redo'> = {
  C: 'copy',
  X: 'cut',
  V: 'paste',
  A: 'selectAll',
  Z: 'undo',
  'Shift+Z': 'redo',
};

/**
 * On macOS the window has no Edit menu roles (they would take Cmd+C/V from the score editor),
 * so Cmd+C/X/V/A/Z in a text field are passed to the browser's own editing commands.
 */
export function nativeEditFor(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>, platform: string) {
  if (platform !== 'darwin' || !e.metaKey || e.ctrlKey || e.altKey) return undefined;
  return NATIVE_EDIT[(e.shiftKey ? 'Shift+' : '') + e.key.toUpperCase()];
}

export function handleKeyDown(e: KeyboardEvent) {
  if (getState().dialog) return;
  if (isTextInput(e.target)) {
    const edit = nativeEditFor(e, window.ctab?.platform ?? '');
    if (edit) {
      e.preventDefault();
      window.ctab.nativeEdit(edit);
    }
    return;
  }
  if (e.isComposing) return;
  const keys = eventToKeys(e);
  if (!keys) return;
  const b = findBinding(keys);
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  // Holding Space must not toggle playback over and over, nor a held digit flip 1 ↔ 11.
  if (e.repeat && !REPEATABLE.test(b.command)) return;
  runCommand(b.command, b.arg);
}

/** A key combination as shown to the user: "Ctrl" is the Command key on macOS. */
export function displayKeys(keys: string, platform: string = (typeof window !== 'undefined' && window.ctab?.platform) || ''): string {
  return platform === 'darwin' ? keys.replace(/^Ctrl\+/, 'Cmd+').replace('Alt+', 'Option+') : keys;
}

/** Shortcut label for a command (first binding), for menus and tooltips. */
export function shortcutFor(command: string, arg?: unknown): string | undefined {
  const keys = BINDINGS.find((b) => b.command === command && (arg === undefined || b.arg === arg))?.keys;
  return keys && displayKeys(keys);
}
