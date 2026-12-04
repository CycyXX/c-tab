import { useMemo, useState } from 'react';
import { addTrack, retuneTrack, updateTrack } from '../../editor/commands';
import { getState } from '../../editor/store';
import { programsFor } from '../../model/instruments';
import { parsePitch, pitchName } from '../../model/pitch';
import { STRING_COUNTS, defaultTuning, findPresetName, tuningPresets } from '../../model/tunings';
import type { StaffView, TrackKind } from '../../model/types';
import { TRACK_COLORS } from '../../model/instruments';
import { Dialog, Field } from './Dialog';

/** Add a track, or edit a track's instrument, tuning, capo and display. */
export function TrackDialog({ track }: { track: number | null }) {
  const song = getState().song;
  const existing = track !== null ? song.tracks[track] : null;
  const [kind, setKind] = useState<TrackKind>(existing?.kind ?? 'guitar');
  const [name, setName] = useState(existing?.name ?? '');
  const [tuning, setTuning] = useState<number[]>(existing ? [...existing.tuning] : defaultTuning('guitar', 6).pitches);
  const [program, setProgram] = useState(existing?.program ?? 29);
  const [capo, setCapo] = useState(existing?.capo ?? 0);
  const [color, setColor] = useState(existing?.color ?? TRACK_COLORS[song.tracks.length % TRACK_COLORS.length]);
  const [view, setView] = useState<StaffView>(existing?.view ?? 'both');
  const [keepPitches, setKeepPitches] = useState(true);
  const [texts, setTexts] = useState<string[]>(() => tuning.map((p) => pitchName(p)));

  const strings = tuning.length;
  const presets = useMemo(() => tuningPresets(kind, strings), [kind, strings]);
  const presetName = findPresetName(kind, tuning) ?? '';
  const tuningChanged = existing && existing.kind !== 'drums' && existing.tuning.join() !== tuning.join();

  const applyTuning = (p: number[]) => {
    setTuning(p);
    setTexts(p.map((x) => pitchName(x)));
  };

  const changeKind = (k: TrackKind) => {
    setKind(k);
    if (k === 'drums') return;
    const n = STRING_COUNTS[k].includes(strings) ? strings : STRING_COUNTS[k][0];
    applyTuning(defaultTuning(k, n).pitches);
    setProgram(k === 'bass' ? 33 : 29);
    if (!name || ['Guitar', 'Bass', 'Drums'].includes(name)) setName('');
  };

  const changeStrings = (n: number) => applyTuning(defaultTuning(kind, n).pitches);

  const setStringText = (i: number, text: string) => {
    const t = [...texts];
    t[i] = text;
    setTexts(t);
    const p = parsePitch(text);
    if (p !== null) {
      const next = [...tuning];
      next[i] = p;
      setTuning(next);
    }
  };

  const nudge = (i: number, d: number) => {
    const next = [...tuning];
    next[i] = Math.max(12, Math.min(96, next[i] + d));
    applyTuning(next);
  };

  const onOk = () => {
    const finalName = name.trim() || (kind === 'bass' ? 'Bass' : kind === 'drums' ? 'Drums' : 'Guitar');
    if (track === null) {
      addTrack({ kind, name: finalName, tuning: kind === 'drums' ? undefined : tuning, tuningName: presetName || undefined, program, color });
      return;
    }
    updateTrack(track, { name: finalName, program, capo, color, view: kind === 'drums' ? 'score' : view });
    if (tuningChanged) retuneTrack(track, tuning, presetName || undefined, keepPitches);
  };

  return (
    <Dialog title={track === null ? 'Add Track' : `Track: ${existing?.name}`} onOk={onOk} okLabel={track === null ? 'Add' : 'Apply'} wide>
      <div className="form-grid">
        <Field label="Name">
          <input value={name} placeholder={kind === 'bass' ? 'Bass' : kind === 'drums' ? 'Drums' : 'Guitar'} onChange={(e) => setName(e.target.value)} data-autofocus />
        </Field>
        <Field label="Instrument">
          <select value={kind} onChange={(e) => changeKind(e.target.value as TrackKind)} disabled={track !== null}>
            <option value="guitar">Guitar</option>
            <option value="bass">Bass</option>
            <option value="drums">Drums</option>
          </select>
        </Field>
        {kind !== 'drums' && (
          <>
            <Field label="Sound">
              <select value={program} onChange={(e) => setProgram(Number(e.target.value))}>
                {programsFor(kind).map((p) => (
                  <option key={p.program} value={p.program}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Strings">
              <select value={strings} onChange={(e) => changeStrings(Number(e.target.value))}>
                {[4, 5, 6, 7, 8, 9].map((n) => (
                  <option key={n} value={n}>
                    {n} strings
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Tuning preset">
              <select
                value={presetName}
                onChange={(e) => {
                  const p = presets.find((x) => x.name === e.target.value);
                  if (p) applyTuning(p.pitches);
                }}
              >
                <option value="">Custom</option>
                {presets.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Capo">
              <input type="number" min={0} max={24} value={capo} onChange={(e) => setCapo(Math.max(0, Number(e.target.value)))} />
            </Field>
            {track !== null && (
              <Field label="Show">
                <select value={view} onChange={(e) => setView(e.target.value as StaffView)}>
                  <option value="both">Tab + notation</option>
                  <option value="tab">Tab only</option>
                  <option value="score">Notation only</option>
                </select>
              </Field>
            )}
          </>
        )}
        <Field label="Color">
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </Field>
      </div>

      {kind !== 'drums' && (
        <>
          <div className="subhead">Strings (highest first) — type a note like E2, F#1, Bb3 or use ▲▼</div>
          <div className="tuning-editor">
            {tuning.map((p, i) => (
              <div className="tuning-string" key={i}>
                <span className="string-no">{i + 1}</span>
                <button onClick={() => nudge(i, 1)} title="Up a semitone">
                  ▲
                </button>
                <input
                  value={texts[i]}
                  className={parsePitch(texts[i]) === null ? 'invalid' : ''}
                  onChange={(e) => setStringText(i, e.target.value)}
                  onBlur={() => setTexts(tuning.map((x) => pitchName(x)))}
                />
                <button onClick={() => nudge(i, -1)} title="Down a semitone">
                  ▼
                </button>
                <span className="midi">{pitchName(p, true, true) !== pitchName(p) ? pitchName(p, true, true) : ''}</span>
              </div>
            ))}
          </div>
          <div className="row-actions">
            <button onClick={() => applyTuning(tuning.map((p) => p - 1))}>All down ½ step</button>
            <button onClick={() => applyTuning(tuning.map((p) => p + 1))}>All up ½ step</button>
            <button
              onClick={() => {
                const next = [...tuning];
                next[next.length - 1] -= 2;
                applyTuning(next);
              }}
            >
              Drop lowest string
            </button>
          </div>
          {tuningChanged && (
            <div className="retune">
              <label>
                <input type="radio" checked={keepPitches} onChange={() => setKeepPitches(true)} /> Keep the notes sounding the same (re-fret)
              </label>
              <label>
                <input type="radio" checked={!keepPitches} onChange={() => setKeepPitches(false)} /> Keep the fret numbers (notes will sound different)
              </label>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
