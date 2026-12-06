import { useMemo, useState } from 'react';
import { setLyrics } from '../../editor/commands';
import { getState } from '../../editor/store';
import { MAX_VERSES, lyricChunks, takesSyllable } from '../../model/lyrics';
import type { LyricsVerse } from '../../model/types';
import { Dialog } from './Dialog';

/** Ctrl+Shift+L: the lyrics of the current track, verse by verse. */
export function LyricsDialog() {
  const st = getState();
  const trackIndex = st.cursor.track;
  const track = st.song.tracks[trackIndex];
  const barCount = st.song.masterBars.length;
  const [verses, setVerses] = useState<LyricsVerse[]>(
    track.lyrics?.length ? track.lyrics.map((v) => ({ ...v })) : [{ startBar: st.cursor.bar, text: '' }],
  );
  const [active, setActive] = useState(0);
  const verse = verses[Math.min(active, verses.length - 1)];

  // Notes from the start bar on that can take a syllable, to compare with the syllables typed.
  const notes = useMemo(() => {
    let n = 0;
    for (let b = verse.startBar; b < barCount; b++) for (const beat of track.bars[b].voices[0]?.beats ?? []) if (takesSyllable(beat)) n++;
    return n;
  }, [verse.startBar, track, barCount]);
  const syllables = useMemo(() => lyricChunks(verse.text).length, [verse.text]);

  const update = (patch: Partial<LyricsVerse>) => setVerses(verses.map((v, i) => (i === active ? { ...v, ...patch } : v)));

  return (
    <Dialog title={`Lyrics: ${track.name}`} wide onOk={() => setLyrics(trackIndex, verses)} okLabel="Save">
      <div className="lyrics-tabs">
        {verses.map((_, i) => (
          <button key={i} className={i === active ? 'active' : ''} onClick={() => setActive(i)}>
            Verse {i + 1}
          </button>
        ))}
        {verses.length < MAX_VERSES && (
          <button
            onClick={() => {
              setVerses([...verses, { startBar: verse.startBar, text: '' }]);
              setActive(verses.length);
            }}
          >
            + Verse
          </button>
        )}
        {verses.length > 1 && (
          <button
            onClick={() => {
              setVerses(verses.filter((_, i) => i !== active));
              setActive(Math.max(0, active - 1));
            }}
          >
            Remove verse {active + 1}
          </button>
        )}
      </div>
      <label className="inline lyrics-start">
        Starts at bar
        <input
          type="number"
          min={1}
          max={barCount}
          value={verse.startBar + 1}
          onChange={(e) => update({ startBar: Math.max(0, Math.min(barCount - 1, Number(e.target.value) - 1)) })}
        />
        <span className={`hint ${syllables > notes ? 'warn' : ''}`}>
          {syllables} syllable{syllables === 1 ? '' : 's'} for {notes} note{notes === 1 ? '' : 's'}
        </span>
      </label>
      <textarea
        className="lyrics-text"
        data-autofocus
        rows={10}
        value={verse.text}
        placeholder="Hel-lo dark-ness my old friend"
        onChange={(e) => update({ text: e.target.value })}
      />
      <p className="hint">
        One syllable per note, from the start bar on (rests, tied notes and grace notes are skipped). Separate words with spaces
        and syllables with a dash: Hel-lo. Two spaces skip a note; a plus puts words on one note: a+lot.
      </p>
    </Dialog>
  );
}
