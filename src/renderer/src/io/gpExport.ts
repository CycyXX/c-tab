import { Settings, exporter } from '@coderline/alphatab';
import type { Song } from '../model/types';
import { toAlphaTab } from '../engine/toAlphaTab';

/**
 * Guitar Pro 7/8 file (.gp), which Guitar Pro 7 and later and MuseScore open.
 * C-Tab's own sound settings (effects, let ring, the reference recording) are not part of it.
 */
export function exportGuitarPro(song: Song): Uint8Array {
  const settings = new Settings();
  // One MIDI channel per track, as in a MIDI file.
  const { score } = toAlphaTab(song, settings, { midiFile: true, guitarPro: true });
  return new exporter.Gp7Exporter().export(score, settings);
}
