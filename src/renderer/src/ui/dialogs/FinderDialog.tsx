import { useMemo, useState } from 'react';
import { setChord } from '../../editor/commands';
import { getState, setState } from '../../editor/store';
import { forEachBeatInRange, selectionRange } from '../../editor/selection';
import { QUALITIES, chordName, findVoicings, identifyChord, parseChordName, shapeText } from '../../model/chords';
import { NOTE_NAMES, SCALES, findScales, scaleLabel, scaleNotes, type ScaleChoice } from '../../model/scales';
import type { Beat, ChordShape, Track } from '../../model/types';
import { ChordDiagram } from '../ChordDiagram';
import { Dialog } from './Dialog';

type Tab = 'chords' | 'scales';

/** Sounding pitches of the selected beats (or the whole track), in order. */
function passagePitches(track: Track, trackIndex: number): number[] {
  const st = getState();
  const r = selectionRange(st);
  const out: number[] = [];
  const take = (b: Beat) => {
    for (const n of b.notes) if (!n.dead && !n.tie) out.push(track.tuning[n.string] + track.capo + n.fret);
  };
  if (r && trackIndex >= r.track0 && trackIndex <= r.track1) forEachBeatInRange(st.song, r, trackIndex, take);
  else for (const bar of track.bars) for (const v of bar.voices) v.beats.forEach(take);
  return out;
}

/** Tools > Chord & Scale Finder: chord shapes by name, and scales chosen or found from the notes. */
export function FinderDialog({ tab: initialTab }: { tab: Tab }) {
  const st = getState();
  const trackIndex = st.cursor.track;
  const track = st.song.tracks[trackIndex];
  const drums = track.kind === 'drums';
  const [tab, setTab] = useState<Tab>(initialTab);

  // ---- chords
  const cursorBeat = track.bars[st.cursor.bar].voices[st.cursor.voice]?.beats[st.cursor.beat];
  const cursorChord = useMemo(
    () => (cursorBeat && !drums ? identifyChord(cursorBeat.notes.filter((n) => !n.dead).map((n) => track.tuning[n.string] + track.capo + n.fret)) : null),
    [cursorBeat, drums, track],
  );
  // Starts on the chord at the cursor: its name, or the chord its notes make (A minor otherwise).
  const [start] = useState(() => (cursorBeat?.chord && parseChordName(cursorBeat.chord)) || (cursorChord && parseChordName(cursorChord)) || null);
  const [root, setRoot] = useState(start?.root ?? 9);
  const [quality, setQuality] = useState(start?.quality.suffix ?? 'm');
  const [picked, setPicked] = useState<ChordShape | null>(null);
  const q = QUALITIES.find((x) => x.suffix === quality) ?? QUALITIES[0];
  const name = chordName({ root, quality: q });
  const voicings = useMemo(() => (drums ? [] : findVoicings(track.tuning, track.capo, { root, quality: q }, 24)), [drums, track, root, q]);

  // ---- scales
  const current = st.view.scale;
  const [scale, setScale] = useState<ScaleChoice>(current ?? { root: 9, scale: 'minorPenta' });
  const pitches = useMemo(() => (drums ? [] : passagePitches(track, trackIndex)), [drums, track, trackIndex]);
  const matches = useMemo(() => (pitches.length ? findScales(pitches, pitches[pitches.length - 1]) : []), [pitches]);
  const used = useMemo(() => [...new Set(pitches.map((p) => p % 12))].sort((a, b) => a - b), [pitches]);

  const showScale = (c: ScaleChoice | null) => setState((s) => ({ view: { ...s.view, scale: c, panels: c ? { ...s.view.panels, fretboard: true } : s.view.panels } }));

  const tabs = (
    <div className="lyrics-tabs">
      <button className={tab === 'chords' ? 'active' : ''} onClick={() => setTab('chords')}>
        Chords
      </button>
      <button className={tab === 'scales' ? 'active' : ''} onClick={() => setTab('scales')}>
        Scales
      </button>
    </div>
  );

  if (drums) {
    return (
      <Dialog title="Chord & Scale Finder" okLabel="Close" onOk={() => undefined} noCancel>
        <p>Select a guitar or bass track first: drum tracks have no strings.</p>
      </Dialog>
    );
  }

  if (tab === 'chords') {
    const chosen = picked && voicings.some((v) => v.frets.join() === picked.frets.join()) ? picked : null;
    return (
      <Dialog
        title="Chord & Scale Finder"
        wide
        okLabel={chosen ? `Insert ${name}` : 'Close'}
        noCancel={!chosen}
        onOk={() => {
          if (chosen) setChord(name, chosen, true);
        }}
      >
        {tabs}
        <div className="finder-row">
          <select value={root} onChange={(e) => setRoot(Number(e.target.value))} aria-label="Root" data-autofocus>
            {NOTE_NAMES.map((n, i) => (
              <option key={n} value={i}>
                {n}
              </option>
            ))}
          </select>
          <select value={quality} onChange={(e) => setQuality(e.target.value)} aria-label="Chord type">
            {QUALITIES.map((x) => (
              <option key={x.suffix} value={x.suffix}>
                {chordName({ root, quality: x })}
              </option>
            ))}
          </select>
          <span className="hint">
            {voicings.length} shape{voicings.length === 1 ? '' : 's'} for {track.name}
            {track.capo ? ` (capo ${track.capo})` : ''}
            {cursorChord ? ` · notes at the cursor: ${cursorChord}` : ''}
          </span>
        </div>
        <div className="chord-choices">
          {voicings.map((v) => (
            <button
              key={v.frets.join()}
              className={`chord-card ${chosen === v ? 'active' : ''}`}
              onClick={() => setPicked(v)}
              onDoubleClick={() => {
                setChord(name, v, true);
                setState({ dialog: null });
              }}
            >
              <ChordDiagram shape={v} />
              <span>{shapeText(v)}</span>
            </button>
          ))}
        </div>
        <p className="hint">Pick a shape and Insert (or double-click it) to put the chord, its diagram and its notes at the cursor.</p>
      </Dialog>
    );
  }

  return (
    <Dialog
      title="Chord & Scale Finder"
      wide
      okLabel="Show on fretboard"
      onOk={() => showScale(scale)}
      footer={
        current ? (
          <button onClick={() => (showScale(null), setState({ dialog: null }))} title="Remove the scale from the fretboard">
            Hide scale
          </button>
        ) : undefined
      }
    >
      {tabs}
      <div className="finder-row">
        <select value={scale.root} onChange={(e) => setScale({ ...scale, root: Number(e.target.value) })} aria-label="Root" data-autofocus>
          {NOTE_NAMES.map((n, i) => (
            <option key={n} value={i}>
              {n}
            </option>
          ))}
        </select>
        <select value={scale.scale} onChange={(e) => setScale({ ...scale, scale: e.target.value })} aria-label="Scale">
          {SCALES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <span className="hint">{scaleNotes(scale).map((p) => NOTE_NAMES[p]).join(' ')}</span>
      </div>
      <div className="subhead">
        Scales that fit the {st.anchor ? 'selected notes' : `notes of ${track.name}`}
        {used.length ? ` (${used.map((p) => NOTE_NAMES[p]).join(' ')})` : ''}
      </div>
      {matches.length ? (
        <div className="finder-list">
          {matches.map((m) => (
            <button
              key={`${m.root}-${m.scale}`}
              className={m.root === scale.root && m.scale === scale.scale ? 'active' : ''}
              onClick={() => setScale({ root: m.root, scale: m.scale })}
              onDoubleClick={() => (showScale(m), setState({ dialog: null }))}
            >
              {scaleLabel(m)}
              <span className="hint">{m.extra ? ` +${m.extra} note${m.extra > 1 ? 's' : ''} not played` : ' · exact'}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="hint">{pitches.length ? 'No scale holds all of these notes.' : 'No notes yet. Pick a scale above.'}</p>
      )}
      <p className="hint">The fretboard marks the scale's notes on every string (the root brighter) while you write; your notes stay orange.</p>
    </Dialog>
  );
}
