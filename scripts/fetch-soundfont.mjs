// Downloads the built-in SoundFont (MuseScore_General, MIT) once into src/renderer/public/sounds/.
// The file is ~40 MB, so it is cached there (git-ignored) instead of being committed.
// If the download fails the app still works: it falls back to alphaTab's small Sonivox bank.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const URL_ = 'https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf3';
const SHA256 = '5b85b6c2c61d10b2b91cddd41efcce7b25cd31c8271d511c73afafbef20b6fa3';
const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer', 'public', 'sounds', 'MuseScore_General.sf3');

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

if (existsSync(target) && sha(readFileSync(target)) === SHA256) process.exit(0);

console.log('Downloading the built-in SoundFont (MuseScore_General.sf3, ~40 MB)…');
try {
  const res = await fetch(URL_);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha(buf) !== SHA256) throw new Error('checksum mismatch');
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, buf);
  console.log('SoundFont saved.');
} catch (e) {
  console.warn(`WARNING: could not download the SoundFont (${e.message}). Playback will use the small Sonivox bank.`);
}
