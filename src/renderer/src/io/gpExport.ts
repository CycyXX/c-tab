import { Settings, exporter, importer, model } from '@coderline/alphatab';
import type { Song } from '../model/types';
import { newSong } from '../model/factory';
import { toAlphaTab } from '../engine/toAlphaTab';

/**
 * Guitar Pro 7/8 file (.gp), which Guitar Pro 7 and later and MuseScore open.
 * C-Tab's own sound settings (effects, let ring, the reference recording) are not part of it.
 */
export function exportGuitarPro(song: Song): Uint8Array {
  const settings = new Settings();
  // One MIDI channel per track, as in a MIDI file.
  const { score } = toAlphaTab(song, settings, { midiFile: true, guitarPro: true });
  for (const track of score.tracks) registerDrumKit(track);
  return new exporter.Gp7Exporter().export(score, settings);
}

let defaultKit: model.InstrumentArticulation[] | null = null;

/**
 * alphaTab's built-in drum kit (the Guitar Pro articulations), read once from an exported
 * drum track: alphaTab writes the whole kit when a track lists none.
 */
function defaultDrumKit(): model.InstrumentArticulation[] {
  if (!defaultKit) {
    const settings = new Settings();
    const { score } = toAlphaTab(newSong([{ kind: 'drums' }], 1), settings, { midiFile: true, guitarPro: true });
    const back = importer.ScoreLoader.loadScoreFromBytes(new exporter.Gp7Exporter().export(score, settings), settings);
    defaultKit = back.tracks[0]?.percussionArticulations ?? [];
  }
  return defaultKit;
}

/**
 * Drum notes carry the drum's id (its General MIDI key), which alphaTab looks up in its kit
 * for drawing and playback. A .gp file stores the position of the drum in the track's kit
 * instead, so the notes would name other drums (42, the closed hi-hat, is the 43rd drum of
 * the full kit: a low agogo). This lists the drums the track uses and numbers the notes by them.
 */
function registerDrumKit(track: model.Track) {
  if (!track.staves.some((s) => s.isPercussion) || track.percussionArticulations.length) return;
  const kit = defaultDrumKit();
  const byId = new Map<number, model.InstrumentArticulation>();
  const articulation = (id: number) => {
    let a = byId.get(id);
    if (!a) {
      const known = kit.find((k) => k.id === id) ?? kit.find((k) => k.outputMidiNumber === id);
      if (known) a = known;
      else {
        // A drum the kit does not have: a snare-like note that plays its own key.
        const snare = kit.find((k) => k.id === 38);
        a = snare
          ? new model.InstrumentArticulation(snare.elementType, snare.staffLine, id, snare.noteHeadDefault, snare.noteHeadHalf, snare.noteHeadWhole, snare.techniqueSymbol, snare.techniqueSymbolPlacement, id)
          : new model.InstrumentArticulation('Snare', 3, id);
      }
      byId.set(id, a);
    }
    return a;
  };
  for (const staff of track.staves)
    for (const bar of staff.bars)
      for (const voice of bar.voices)
        for (const beat of voice.beats)
          for (const note of beat.notes) {
            if (note.percussionArticulation < 0) continue;
            note.percussionArticulation = track.getOrRegisterPercussionArticulation(articulation(note.percussionArticulation));
          }
}
