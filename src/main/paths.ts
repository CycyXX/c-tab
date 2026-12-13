import { extname, isAbsolute, normalize } from 'node:path';

/**
 * Which files the renderer may have the main process read or write. The renderer gets paths
 * from song files too (a reference recording), so a path is not trusted just because it is
 * asked for:
 * - Only song, Guitar Pro, audio and SoundFont files are read, and only up to MAX_READ_BYTES.
 * - Network paths (\\server\share\…) are refused unless the user picked them in a dialog or
 *   they came from the recent list or the command line. Opening one makes Windows sign in to
 *   that server, which a song file must not be able to trigger (on Linux and macOS a leading
 *   // is refused too, which is harmless).
 * - A file is only written with the extension of its kind (no .exe or .lnk into Startup).
 */

export const READABLE_EXTENSIONS = new Set([
  '.ctab',
  '.gp',
  '.gpx',
  '.gp5',
  '.gp4',
  '.gp3',
  '.gtp',
  '.tg',
  '.xml',
  '.musicxml',
  '.mp3',
  '.wav',
  '.ogg',
  '.flac',
  '.m4a',
  '.aac',
  '.sf2',
  '.sf3',
]);

/** Larger files are refused: they would be copied whole into the renderer. */
export const MAX_READ_BYTES = 512 * 1024 * 1024;

export function isNetworkPath(p: string): boolean {
  return /^[\\/]{2}/.test(p);
}

export class PathPolicy {
  private readonly approved = new Set<string>();

  /** Paths compare without case on Windows and macOS, whose file systems ignore it; not on Linux. */
  constructor(private readonly caseSensitive = process.platform === 'linux') {}

  private key(p: string) {
    const n = normalize(p);
    return this.caseSensitive ? n : n.toLowerCase();
  }

  /** A path the user chose (dialog, recent list, command line). */
  approve(p: string | null | undefined) {
    if (p) this.approved.add(this.key(p));
  }

  isApproved(p: string) {
    return this.approved.has(this.key(p));
  }

  /** Why the path may not be read, or null when it may. */
  readRefusal(p: unknown): string | null {
    if (typeof p !== 'string' || !isAbsolute(p)) return 'not an absolute path';
    if (!READABLE_EXTENSIONS.has(extname(p).toLowerCase())) return 'not a song, audio or SoundFont file';
    if (isNetworkPath(p) && !this.isApproved(p)) return 'a network path that was not chosen in C-Tab';
    return null;
  }

  /** Why the path may not be written for a file of the given extensions, or null when it may. */
  writeRefusal(p: unknown, extensions: string[]): string | null {
    if (typeof p !== 'string' || !isAbsolute(p)) return 'not an absolute path';
    const ext = extname(p).toLowerCase().slice(1);
    if (!extensions.includes('*') && !extensions.includes(ext)) return `not a .${extensions[0]} file`;
    if (isNetworkPath(p) && !this.isApproved(p)) return 'a network path that was not chosen in C-Tab';
    return null;
  }
}
