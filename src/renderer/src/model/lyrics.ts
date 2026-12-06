import { model } from '@coderline/alphatab';
import type { Beat, Track } from './types';

export const MAX_VERSES = 5;

/** The syllables of a verse, one per note ('' = a note without a syllable). */
export function lyricChunks(text: string): string[] {
  const l = new model.Lyrics();
  l.text = text;
  l.finish();
  return l.chunks;
}

/** Whether a beat gets a syllable: it has notes that are played (not rests, ties or grace notes). */
export function takesSyllable(beat: Beat): boolean {
  return !beat.grace && beat.notes.length > 0 && !beat.notes.every((n) => n.tie);
}

/** The syllables of each verse on the beats of the first voice. */
export function lyricsByBeat(track: Track): Map<Beat, string[]> {
  const out = new Map<Beat, string[]>();
  const verses = track.lyrics ?? [];
  verses.forEach((verse, vi) => {
    const chunks = lyricChunks(verse.text);
    let ci = 0;
    for (let b = Math.max(0, verse.startBar); b < track.bars.length && ci < chunks.length; b++) {
      for (const beat of track.bars[b].voices[0]?.beats ?? []) {
        if (ci >= chunks.length) break;
        if (!takesSyllable(beat)) continue;
        const chunk = chunks[ci++];
        if (!chunk) continue;
        let list = out.get(beat);
        if (!list) out.set(beat, (list = new Array<string>(verses.length).fill('')));
        list[vi] = chunk;
      }
    }
  });
  return out;
}

/** Writes syllables back as verse text (the reverse of lyricChunks). */
export function chunksToText(chunks: string[]): string {
  let text = '';
  for (const c of chunks) text += c ? `${c.replace(/ /g, '+')} ` : ' ';
  return text.trimEnd();
}
