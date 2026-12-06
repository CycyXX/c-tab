import { describe, expect, it } from 'vitest';
import { toAccelerator } from '../src/main/accelerator';
import { PathPolicy, isNetworkPath } from '../src/main/paths';

describe('file access from the renderer', () => {
  const abs = process.platform === 'win32' ? 'C:\\Music\\' : '/music/';

  it('reads songs, Guitar Pro, audio and SoundFont files only', () => {
    const p = new PathPolicy();
    expect(p.readRefusal(`${abs}song.ctab`)).toBeNull();
    expect(p.readRefusal(`${abs}take.MP3`)).toBeNull();
    expect(p.readRefusal(`${abs}bank.sf2`)).toBeNull();
    expect(p.readRefusal(`${abs}secrets.txt`)).toMatch(/not a song/);
    expect(p.readRefusal('relative.ctab')).toMatch(/absolute/);
    expect(p.readRefusal(42)).toMatch(/absolute/);
  });

  it('refuses network paths a song file points to, unless the user chose them', () => {
    const p = new PathPolicy();
    expect(isNetworkPath('\\\\server\\share\\take.mp3')).toBe(true);
    expect(isNetworkPath('//server/share/take.mp3')).toBe(true);
    expect(p.readRefusal('\\\\server\\share\\take.mp3')).toMatch(/network/);
    p.approve('\\\\server\\share\\take.mp3');
    expect(p.readRefusal('\\\\SERVER\\share\\take.mp3')).toBeNull();
  });

  it('writes a file only with the extension of its kind', () => {
    const p = new PathPolicy();
    expect(p.writeRefusal(`${abs}song.ctab`, ['ctab'])).toBeNull();
    expect(p.writeRefusal(`${abs}evil.exe`, ['ctab'])).toMatch(/\.ctab/);
    expect(p.writeRefusal(`${abs}song.CTAB`, ['ctab'])).toBeNull();
    expect(p.writeRefusal('\\\\server\\x\\song.ctab', ['ctab'])).toMatch(/network/);
  });
});

describe('menu shortcut labels', () => {
  it('converts keymap keys to Electron accelerators', () => {
    expect(toAccelerator('Ctrl+Shift+ArrowUp')).toBe('Ctrl+Shift+Up');
    expect(toAccelerator('Shift+G')).toBe('Shift+G');
    expect(toAccelerator('+')).toBe('Plus');
    expect(toAccelerator('Ctrl++')).toBe('Ctrl+Plus');
    expect(toAccelerator('Escape')).toBe('Esc');
    expect(toAccelerator('Ctrl+?')).toBe('Ctrl+?');
    expect(toAccelerator('Ctrl+é')).toBeUndefined();
  });
});
