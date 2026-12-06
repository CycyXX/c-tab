import { useMemo, useState } from 'react';
import { setChord } from '../../editor/commands';
import { getState } from '../../editor/store';
import { findVoicings, identifyChord, parseChordName, sameShape, shapeFromNotes, shapeText, type ParsedChord } from '../../model/chords';
import type { ChordShape } from '../../model/types';
import { ChordDiagram } from '../ChordDiagram';
import { Dialog } from './Dialog';

interface Choice {
  key: string;
  label: string;
  shape: ChordShape | null;
}

const NONE = 'none';
const keyOf = (shape: ChordShape) => shape.frets.join(',');

/** Shift+C: the chord name of the beat and its diagram, picked from shapes found for the name. */
export function ChordDialog() {
  const st = getState();
  const track = st.song.tracks[st.cursor.track];
  const beat = track.bars[st.cursor.bar].voices[st.cursor.voice]?.beats[st.cursor.beat];
  const drums = track.kind === 'drums';
  const fromNotes = useMemo(
    () => (beat && !drums ? shapeFromNotes(beat.notes, track.tuning.length) : null),
    [beat, drums, track.tuning.length],
  );
  const notesName = useMemo(() => {
    if (!beat || drums) return null;
    return identifyChord(beat.notes.filter((n) => !n.dead).map((n) => track.tuning[n.string] + track.capo + n.fret));
  }, [beat, drums, track]);

  const [name, setName] = useState(beat?.chord ?? notesName ?? '');
  const [picked, setPicked] = useState<string | null>(null);
  const [write, setWrite] = useState(!beat || beat.notes.length === 0);
  const trimmed = name.trim();
  const parsed = useMemo(() => parseChordName(trimmed), [trimmed]);

  const choices = useMemo(() => {
    const out: Choice[] = [{ key: NONE, label: 'No diagram', shape: null }];
    if (drums) return out;
    const add = (label: string, shape: ChordShape) => {
      if (!out.some((c) => c.shape && sameShape(c.shape, shape))) out.push({ key: keyOf(shape), label, shape });
    };
    const saved = track.chords?.[trimmed];
    if (saved && saved.frets.length === track.tuning.length) add('Saved', saved);
    if (fromNotes) add(notesName ? `Notes (${notesName})` : 'Notes at cursor', fromNotes);
    if (parsed) for (const v of findVoicings(track.tuning, track.capo, parsed)) add(shapeText(v), v);
    return out;
  }, [drums, track, trimmed, fromNotes, notesName, parsed]);

  // Without a pick: the saved diagram, the notes when they are this chord, else the easiest shape.
  const fallback = useMemo(() => {
    if (!trimmed) return NONE;
    const saved = track.chords?.[trimmed];
    if (saved) return keyOf(saved);
    const notesChord = notesName ? parseChordName(notesName) : null;
    if (fromNotes && (notesName === trimmed || (parsed && notesChord && sameChord(parsed, notesChord)))) return keyOf(fromNotes);
    return choices.find((c) => c.shape && (!fromNotes || !sameShape(c.shape, fromNotes)))?.key ?? NONE;
  }, [trimmed, track, fromNotes, notesName, parsed, choices]);
  const current = choices.find((c) => c.key === (picked ?? fallback)) ?? choices[0];
  const canWrite = !!current.shape && !st.anchor && !(fromNotes && current.shape && sameShape(current.shape, fromNotes));

  return (
    <Dialog
      title="Chord"
      wide
      onOk={() => {
        if (!trimmed) setChord('', undefined);
        else setChord(trimmed, current.shape, write && canWrite);
      }}
    >
      <label className="inline chord-name">
        Name
        <input
          className="wide-input"
          data-autofocus
          value={name}
          placeholder="e.g. Em7, D/F#, Cadd9"
          onChange={(e) => {
            setName(e.target.value);
            setPicked(null);
          }}
        />
      </label>
      {trimmed && !parsed && !drums && <p className="hint">C-Tab does not know this chord, so it can't suggest shapes; the name is kept.</p>}
      {!drums && trimmed && (
        <div className="chord-choices" role="listbox" aria-label="Diagram">
          {choices.map((c) => (
            <button
              key={c.key}
              role="option"
              aria-selected={c.key === current.key}
              className={`chord-card ${c.key === current.key ? 'active' : ''}`}
              onClick={() => setPicked(c.key)}
            >
              {c.shape ? <ChordDiagram shape={c.shape} /> : <div className="chord-none">—</div>}
              <span>{c.label}</span>
            </button>
          ))}
        </div>
      )}
      {!drums && trimmed && (
        <label className="inline">
          <input type="checkbox" checked={write && canWrite} disabled={!canWrite} onChange={(e) => setWrite(e.target.checked)} />
          Write the chord's notes into the beat at the cursor
        </label>
      )}
      <p className="hint">The diagram is shown above the staff wherever this chord name is used on the track. Leave the name empty to remove it.</p>
    </Dialog>
  );
}

function sameChord(a: ParsedChord, b: ParsedChord): boolean {
  return a.root === b.root && a.quality === b.quality && a.bass === b.bass;
}
