import { setCursor, setFret } from '../editor/commands';
import { getState, useEditor } from '../editor/store';
import { DRUM_LANES, drumLaneName } from '../model/instruments';
import { pitchName } from '../model/pitch';
import { edit, setState } from '../editor/store';
import { NOTE_NAMES, scaleDegree, scaleLabel } from '../model/scales';
import { PanelClose } from './PanelClose';

const FRETS = 24;
const INLAYS = new Set([3, 5, 7, 9, 15, 17, 19, 21]);
const DOUBLE = new Set([12, 24]);

/** Clickable fretboard showing the notes of the beat under the cursor. */
export function Fretboard() {
  const track = useEditor((s) => s.song.tracks[s.cursor.track]);
  const cursor = useEditor((s) => s.cursor);
  const beat = useEditor((s) => s.song.tracks[s.cursor.track]?.bars[s.cursor.bar]?.voices[s.cursor.voice]?.beats[s.cursor.beat]);
  const scale = useEditor((s) => s.view.scale);
  if (!track) return null;

  if (track.kind === 'drums') {
    return (
      <div className="fretboard drums">
        <PanelClose command="view.fretboard" name="the drum pads" />
        {track.tuning.map((id, lane) => {
          const on = !!beat?.notes.some((n) => n.string === lane);
          return (
            <button
              key={lane}
              className={`pad ${on ? 'on' : ''} ${cursor.string === lane ? 'cur' : ''}`}
              title={drumLaneName(id)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleDrum(lane)}
            >
              {DRUM_LANES.find((l) => l.id === id)?.short ?? id}
              <small>{drumLaneName(id)}</small>
            </button>
          );
        })}
      </div>
    );
  }

  const strings = track.tuning;
  return (
    <div className="fretboard" onMouseDown={(e) => e.preventDefault()}>
      <PanelClose command="view.fretboard" name="the fretboard" />
      {scale && (
        <div className="fb-scale">
          <button className="link" title="Change the scale" onClick={() => setState({ dialog: { type: 'finder', tab: 'scales' } })}>
            {scaleLabel(scale)}
          </button>
          <button className="small" title="Hide the scale" onClick={() => setState((st) => ({ view: { ...st.view, scale: null } }))}>
            ×
          </button>
        </div>
      )}
      <div className="fb-grid" style={{ gridTemplateRows: `repeat(${strings.length}, 1fr)` }}>
        {strings.map((pitch, s) => (
          <div key={s} className={`fb-string ${cursor.string === s ? 'cur' : ''}`}>
            <div className="fb-label" onClick={() => setCursor({ string: s })}>
              {pitchName(pitch, false)}
            </div>
            {Array.from({ length: FRETS + 1 }, (_, f) => {
              const on = beat?.notes.some((n) => n.string === s && n.fret === f);
              const sounding = pitch + f + track.capo;
              const degree = scale ? scaleDegree(scale, sounding) : -1;
              return (
                <div
                  key={f}
                  className={`fb-fret ${f === 0 ? 'nut' : ''} ${on ? 'on' : ''} ${degree >= 0 ? 'in-scale' : ''} ${degree === 0 ? 'root' : ''}`}
                  title={`${pitchName(pitch + f + track.capo)} (string ${s + 1}, fret ${f})`}
                  onClick={() => {
                    setCursor({ string: s });
                    setFret(f);
                  }}
                >
                  {on ? f : degree >= 0 ? <span className="fb-note">{NOTE_NAMES[sounding % 12]}</span> : ''}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="fb-numbers">
        <div className="fb-label" />
        {Array.from({ length: FRETS + 1 }, (_, f) => (
          <div key={f} className="fb-num">
            {INLAYS.has(f) ? '•' : DOUBLE.has(f) ? '••' : ''}
            <span>{f}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function toggleDrum(lane: number) {
  const on = getState().song.tracks[getState().cursor.track].bars[getState().cursor.bar].voices[getState().cursor.voice]?.beats[
    getState().cursor.beat
  ]?.notes.some((n) => n.string === lane);
  setCursor({ string: lane });
  if (!on) setFret(0);
  else
    edit('Remove drum hit', (song, c) => {
      const beat = song.tracks[c.track].bars[c.bar].voices[c.voice]?.beats[c.beat];
      if (beat) beat.notes = beat.notes.filter((n) => n.string !== lane);
    });
}
