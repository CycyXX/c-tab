import { describe, expect, it } from 'vitest';
import { displayKeys, nativeEditFor } from '../src/renderer/src/app/keymap';
import { toAccelerator } from '../src/main/accelerator';
import { PathPolicy, isNetworkPath } from '../src/main/paths';

describe('file access from the renderer', () => {
  const abs = process.platform === 'win32' ? 'C:\\Music\\' : '/music/';
  // A network path in the form that counts as absolute on this system.
  const unc = (p: string) => (process.platform === 'win32' ? '\\\\' + p.replace(/\//g, '\\') : '//' + p);

  it('reads songs, Guitar Pro, TuxGuitar, audio and SoundFont files only', () => {
    const p = new PathPolicy();
    expect(p.readRefusal(`${abs}song.ctab`)).toBeNull();
    expect(p.readRefusal(`${abs}tab.gp5`)).toBeNull();
    expect(p.readRefusal(`${abs}Tab.TG`)).toBeNull();
    expect(p.readRefusal(`${abs}take.MP3`)).toBeNull();
    expect(p.readRefusal(`${abs}bank.sf2`)).toBeNull();
    expect(p.readRefusal(`${abs}secrets.txt`)).toMatch(/not a song/);
    expect(p.readRefusal('relative.ctab')).toMatch(/absolute/);
    expect(p.readRefusal(42)).toMatch(/absolute/);
  });

  it('refuses network paths a song file points to, unless the user chose them', () => {
    const p = new PathPolicy(false);
    expect(isNetworkPath('\\\\server\\share\\take.mp3')).toBe(true);
    expect(isNetworkPath('//server/share/take.mp3')).toBe(true);
    expect(p.readRefusal(unc('server/share/take.mp3'))).toMatch(/network/);
    p.approve(unc('server/share/take.mp3'));
    expect(p.readRefusal(unc('SERVER/share/take.mp3'))).toBeNull();
  });

  it('compares paths without case only where the file system ignores it', () => {
    const linux = new PathPolicy(true);
    linux.approve('//server/share/a.mp3');
    expect(linux.isApproved('//server/share/A.mp3')).toBe(false);
    const other = new PathPolicy(false);
    other.approve('//server/share/a.mp3');
    expect(other.isApproved('//server/share/A.mp3')).toBe(true);
  });

  it('writes a file only with the extension of its kind', () => {
    const p = new PathPolicy();
    expect(p.writeRefusal(`${abs}song.ctab`, ['ctab'])).toBeNull();
    expect(p.writeRefusal(`${abs}evil.exe`, ['ctab'])).toMatch(/\.ctab/);
    expect(p.writeRefusal(`${abs}song.CTAB`, ['ctab'])).toBeNull();
    expect(p.writeRefusal(unc('server/x/song.ctab'), ['ctab'])).toMatch(/network/);
  });
});

describe('menu shortcut labels', () => {
  it('converts keymap keys to Electron accelerators', () => {
    expect(toAccelerator('Ctrl+Shift+ArrowUp')).toBe('CmdOrCtrl+Shift+Up');
    expect(toAccelerator('Shift+G')).toBe('Shift+G');
    expect(toAccelerator('+')).toBe('Plus');
    expect(toAccelerator('Ctrl++')).toBe('CmdOrCtrl+Plus');
    expect(toAccelerator('Escape')).toBe('Esc');
    expect(toAccelerator('Ctrl+?')).toBe('CmdOrCtrl+?');
    expect(toAccelerator('Ctrl+é')).toBeUndefined();
  });
});

describe('macOS text-field editing and shortcut labels', () => {
  const ev = (key: string, o: object = {}) => ({ key, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, ...o });
  it('maps Cmd+C/X/V/A/Z to the native edit commands on macOS only', () => {
    expect(nativeEditFor(ev('c'), 'darwin')).toBe('copy');
    expect(nativeEditFor(ev('z', { shiftKey: true }), 'darwin')).toBe('redo');
    expect(nativeEditFor(ev('c'), 'linux')).toBeUndefined();
    expect(nativeEditFor(ev('s'), 'darwin')).toBeUndefined();
    expect(nativeEditFor(ev('c', { metaKey: false, ctrlKey: true }), 'darwin')).toBeUndefined();
  });
  it('shows Cmd instead of Ctrl on macOS', () => {
    expect(displayKeys('Ctrl+Shift+S', 'darwin')).toBe('Cmd+Shift+S');
    expect(displayKeys('Ctrl+Shift+S', 'win32')).toBe('Ctrl+Shift+S');
  });
});
