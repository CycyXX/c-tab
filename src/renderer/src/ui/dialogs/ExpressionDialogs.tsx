import { useState } from 'react';
import * as cmd from '../../editor/commands';
import { getState, useEditor } from '../../editor/store';
import { LEFT_FINGERS, RASGUEADOS, RIGHT_FINGERS, WHAMMY_AMOUNTS, WHAMMY_PRESETS, whammyPreset } from '../../model/expression';
import { Dialog, Field, closeDialog } from './Dialog';

function cursorBeat() {
  const st = getState();
  return st.song.tracks[st.cursor.track].bars[st.cursor.bar].voices[st.cursor.voice]?.beats[st.cursor.beat];
}

const needBeat = (title: string, what = 'a beat') => (
  <Dialog title={title}>
    <p>Put the cursor on {what} first.</p>
  </Dialog>
);

/** W: whammy bar dive, dip or pull-up on the beat. */
export function WhammyDialog() {
  const st = getState();
  const beat = cursorBeat();
  const existing = beat?.whammy ? whammyPreset(beat.whammy.points) : null;
  const [preset, setPreset] = useState(Math.max(0, WHAMMY_PRESETS.findIndex((p) => p.id === existing?.id)));
  const [amount, setAmount] = useState(existing?.amount ?? 4);
  if (st.song.tracks[st.cursor.track].kind === 'drums') return needBeat('Whammy bar', 'a guitar or bass track');
  if (!beat && !st.anchor) return needBeat('Whammy bar');
  const points = WHAMMY_PRESETS[preset].points(amount);
  // Preview: 0 in the middle, a step (4 quarter tones) is 6 px.
  const y = (v: number) => 30 - v * 1.5;
  return (
    <Dialog
      title="Whammy bar"
      onOk={() => cmd.setWhammy({ points })}
      footer={
        beat?.whammy ? (
          <button
            onClick={() => {
              cmd.setWhammy(undefined);
              closeDialog();
            }}
          >
            Remove whammy
          </button>
        ) : undefined
      }
    >
      <div className="template-list">
        {WHAMMY_PRESETS.map((p, i) => (
          <button key={p.id} className={`template ${i === preset ? 'active' : ''}`} onClick={() => setPreset(i)} data-autofocus={i === preset || undefined}>
            {p.name}
          </button>
        ))}
      </div>
      <Field label="Depth">
        <select value={amount} onChange={(e) => setAmount(Number(e.target.value))}>
          {WHAMMY_AMOUNTS.map((a) => (
            <option key={a.v} value={a.v}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <svg className="bend-preview" viewBox="-4 -12 128 84">
        <line x1={0} x2={120} y1={30} y2={30} className="grid" />
        <polyline points={points.map((q) => `${q.offset * 2},${y(q.value)}`).join(' ')} />
      </svg>
      <p className="hint">The whammy bar bends every note of the beat. Below the line dives down, above pulls up.</p>
    </Dialog>
  );
}

/** Note > Rasgueado: a flamenco strumming pattern on the beat. */
export function RasgueadoDialog() {
  const st = getState();
  const beat = cursorBeat();
  if (st.song.tracks[st.cursor.track].kind === 'drums') return needBeat('Rasgueado', 'a guitar or bass track');
  if (!beat && !st.anchor) return needBeat('Rasgueado');
  const pick = (r: (typeof RASGUEADOS)[number]['id'] | undefined) => {
    cmd.setRasgueado(r);
    closeDialog();
  };
  return (
    <Dialog title="Rasgueado">
      <div className="template-list">
        {RASGUEADOS.map((r) => (
          <button key={r.id} className={`template ${beat?.rasgueado === r.id ? 'active' : ''}`} onClick={() => pick(r.id)}>
            {r.name}
          </button>
        ))}
        <button className="template" onClick={() => pick(undefined)}>
          none
        </button>
      </div>
      <p className="hint">
        The fingers strike the strings one after another: p thumb, i index, m middle, a ring, e little finger. Playback plays the
        strokes across the beat's chord.
      </p>
    </Dialog>
  );
}

/** F: which finger plays the note, for each hand. */
export function FingeringDialog() {
  const st = getState();
  // Live: the buttons show the fingers as they are set.
  const note = useEditor((s) => s.song.tracks[s.cursor.track].bars[s.cursor.bar].voices[s.cursor.voice]?.beats[s.cursor.beat]?.notes.find((n) => n.string === s.cursor.string));
  if (st.song.tracks[st.cursor.track].kind === 'drums') return needBeat('Fingering', 'a guitar or bass track');
  if (!note && !st.anchor) return needBeat('Fingering', 'a note');
  const tabOnly = st.song.tracks[st.cursor.track].view === 'tab';
  return (
    <Dialog title="Fingering" okLabel="Done" onOk={() => undefined} noCancel>
      <div className="subhead">Fretting hand</div>
      <div className="template-list">
        {LEFT_FINGERS.map((f) => (
          <button
            key={f.id}
            className={`template ${note?.leftFinger === f.id ? 'active' : ''}`}
            title={f.name}
            data-autofocus={f.id === 1 || undefined}
            onClick={() => cmd.setLeftFinger(f.id)}
          >
            {f.label}
          </button>
        ))}
        <button className="template" onClick={() => cmd.setLeftFinger(undefined)}>
          none
        </button>
      </div>
      <div className="subhead">Picking hand</div>
      <div className="template-list">
        {RIGHT_FINGERS.map((f) => (
          <button key={f.id} className={`template ${note?.rightFinger === f.id ? 'active' : ''}`} title={f.name} onClick={() => cmd.setRightFinger(f.id)}>
            {f.id}
          </button>
        ))}
        <button className="template" onClick={() => cmd.setRightFinger(undefined)}>
          none
        </button>
      </div>
      <p className="hint">
        Applies to the note under the cursor (or the selected notes). It shows next to the notes in standard notation
        {tabOnly ? '; with tab only, above single notes' : ''}.
      </p>
    </Dialog>
  );
}
