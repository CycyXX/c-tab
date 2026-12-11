/** Converts the keymap's key names to Electron menu accelerators (shown as labels; Ctrl is Cmd on macOS). */

const KEY_NAMES: Record<string, string> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Escape: 'Esc',
  '+': 'Plus',
};
const PLAIN_KEY = /^([A-Z0-9]|F\d{1,2}|Space|Tab|Backspace|Delete|Insert|Enter|Home|End|PageUp|PageDown|Up|Down|Left|Right|Esc|Plus|[-=,./;'[\]\\`~!@#$%^&*()_{}|:"<>?])$/;

/** "Ctrl+Shift+ArrowUp" (the keymap's form) as an Electron accelerator; undefined if it has no such form. */
export function toAccelerator(keys: string): string | undefined {
  const cut = keys.length <= 1 ? -1 : keys.lastIndexOf('+', keys.length - 2);
  const mods = cut < 0 ? [] : keys.slice(0, cut).split('+');
  const key = KEY_NAMES[keys.slice(cut + 1)] ?? keys.slice(cut + 1);
  if (!PLAIN_KEY.test(key) || !mods.every((m) => m === 'Ctrl' || m === 'Shift' || m === 'Alt')) return undefined;
  return [...mods.map((m) => (m === 'Ctrl' ? 'CmdOrCtrl' : m)), key].join('+');
}
