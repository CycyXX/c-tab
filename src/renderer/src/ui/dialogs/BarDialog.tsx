import { useState } from 'react';
import { setBarProperties } from '../../editor/commands';
import { selectionRange } from '../../editor/selection';
import { getState } from '../../editor/store';
import type { Direction, MasterBar } from '../../model/types';
import { DIRECTIONS } from '../../model/directions';
import { SWINGS } from '../../model/swing';
import { Dialog, Field } from './Dialog';

const KEY_NAMES: Record<number, [string, string]> = {
  [-7]: ['Cb', 'Ab'],
  [-6]: ['Gb', 'Eb'],
  [-5]: ['Db', 'Bb'],
  [-4]: ['Ab', 'F'],
  [-3]: ['Eb', 'C'],
  [-2]: ['Bb', 'G'],
  [-1]: ['F', 'D'],
  0: ['C', 'A'],
  1: ['G', 'E'],
  2: ['D', 'B'],
  3: ['A', 'F#'],
  4: ['E', 'C#'],
  5: ['B', 'G#'],
  6: ['F#', 'D#'],
  7: ['C#', 'A#'],
};

function accidentals(k: number) {
  if (k === 0) return 'no sharps/flats';
  return `${Math.abs(k)} ${k > 0 ? 'sharp' : 'flat'}${Math.abs(k) > 1 ? 's' : ''}`;
}

const SECTION_SUGGESTIONS = ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Solo', 'Breakdown', 'Interlude', 'Outro'];

/** Time signature, key, tempo, repeats, endings and section for the bar(s) at the cursor. */
export function BarDialog() {
  const st = getState();
  const r = selectionRange(st);
  const from = r ? r.start.bar : st.cursor.bar;
  const to = r ? r.end.bar : st.cursor.bar;
  const mb = st.song.masterBars[from];
  const endMb = st.song.masterBars[to];
  // Effective tempo at this bar.
  let effTempo = st.song.tempo;
  for (let i = 1; i <= from; i++) if (st.song.masterBars[i].tempo) effTempo = st.song.masterBars[i].tempo!;

  const [num, setNum] = useState(mb.num);
  const [den, setDen] = useState(mb.den);
  const [key, setKey] = useState(mb.key);
  const [minor, setMinor] = useState(!!mb.minor);
  const [tempoChange, setTempoChange] = useState(from === 0 || !!mb.tempo);
  const [tempo, setTempo] = useState(from === 0 ? st.song.tempo : (mb.tempo ?? effTempo));
  const [repeatStart, setRepeatStart] = useState(!!mb.repeatStart);
  const [repeatEnd, setRepeatEnd] = useState(endMb.repeatEnd ?? 0);
  const [endings, setEndings] = useState<number[]>(mb.endings ?? []);
  const [section, setSection] = useState(mb.section ?? '');
  const [feel, setFeel] = useState(mb.tripletFeel ?? '');
  const [doubleBar, setDoubleBar] = useState(!!endMb.doubleBar);
  const [lineBreak, setLineBreak] = useState(!!mb.lineBreak);
  const [noBreak, setNoBreak] = useState(!mb.lineBreak && !!mb.noBreak);
  const isTarget = (d: Direction) => DIRECTIONS.find((x) => x.id === d)?.kind === 'target';
  // Targets (segno, coda, fine) go on the first bar, a jump (D.S. al Coda…) on the last.
  const [targets, setTargets] = useState<Direction[]>((mb.directions ?? []).filter(isTarget));
  const [jump, setJump] = useState<Direction | ''>((endMb.directions ?? []).find((d) => !isTarget(d)) ?? '');
  const [pickup, setPickup] = useState(!!mb.pickup);
  const [ramp, setRamp] = useState(!!mb.tempoRamp);
  // The tempo the ramp leads to: the next bar that sets one.
  let nextTempo: number | undefined;
  for (let i = from + 1; i < st.song.masterBars.length && nextTempo === undefined; i++) nextTempo = st.song.masterBars[i].tempo;

  const onOk = () => {
    // Like the signatures, the swing feel only changes when it was edited, so bars of a
    // selection keep their own.
    const all: Partial<MasterBar> = {};
    if (feel !== (mb.tripletFeel ?? '')) all.tripletFeel = (feel || undefined) as MasterBar['tripletFeel'];
    if (num !== mb.num) all.num = num;
    if (den !== mb.den) all.den = den;
    if (key !== mb.key) all.key = key;
    if (minor !== !!mb.minor) all.minor = minor;
    setBarProperties({
      from,
      to,
      all,
      // Bar-specific marks go on the first / last bar of the range.
      first: {
        ...(from === to ? { directions: [...targets, ...(jump ? [jump] : [])] } : { directions: [...targets, ...(mb.directions ?? []).filter((d) => !isTarget(d))] }),
        ...(from === 0 ? { pickup } : {}),
        repeatStart,
        endings,
        section: section.trim() || undefined,
        tempo: from > 0 && tempoChange ? tempo : undefined,
        tempoRamp: tempoChange && ramp,
        lineBreak: from > 0 && lineBreak,
        noBreak: from > 0 && !lineBreak && noBreak,
      },
      last: {
        repeatEnd: repeatEnd > 1 ? repeatEnd : 0,
        doubleBar,
        ...(from === to ? {} : { directions: [...(endMb.directions ?? []).filter(isTarget), ...(jump ? [jump] : [])] }),
      },
      songTempo: from === 0 ? tempo : undefined,
    });
  };

  return (
    <Dialog title={from === to ? `Bar ${from + 1}` : `Bars ${from + 1}–${to + 1}`} onOk={onOk} wide>
      <div className="form-grid">
        <Field label="Time signature">
          <span className="inline">
            <input type="number" min={1} max={32} value={num} onChange={(e) => setNum(Math.max(1, Number(e.target.value)))} data-autofocus />
            <span>/</span>
            <select value={den} onChange={(e) => setDen(Number(e.target.value))}>
              {[1, 2, 4, 8, 16, 32].map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <span className="presets">
              {['4/4', '3/4', '6/8', '7/8', '5/4', '12/8', '2/4'].map((p) => (
                <button
                  key={p}
                  onClick={(e) => {
                    e.preventDefault();
                    const [a, b] = p.split('/').map(Number);
                    setNum(a);
                    setDen(b);
                  }}
                >
                  {p}
                </button>
              ))}
            </span>
          </span>
        </Field>
        <Field label="Key signature">
          <span className="inline">
            <select value={key} onChange={(e) => setKey(Number(e.target.value))}>
              {Object.keys(KEY_NAMES)
                .map(Number)
                .sort((a, b) => a - b)
                .map((k) => (
                  <option key={k} value={k}>
                    {KEY_NAMES[k][minor ? 1 : 0]} {minor ? 'minor' : 'major'} ({accidentals(k)})
                  </option>
                ))}
            </select>
            <label className="check">
              <input type="checkbox" checked={minor} onChange={(e) => setMinor(e.target.checked)} /> minor
            </label>
          </span>
        </Field>
        <Field label="Tempo" hint={from === 0 ? 'Initial tempo of the song' : `Current tempo here: ${effTempo} BPM`}>
          <span className="inline">
            {from > 0 && (
              <label className="check">
                <input type="checkbox" checked={tempoChange} onChange={(e) => setTempoChange(e.target.checked)} /> change to
              </label>
            )}
            <input
              type="number"
              min={20}
              max={400}
              value={tempo}
              disabled={!tempoChange}
              onChange={(e) => setTempo(Math.max(1, Number(e.target.value)))}
            />
            <span>BPM</span>
            <label
              className="check"
              title="The tempo changes gradually from here to the next tempo change (accel. or rit.), instead of jumping there"
            >
              <input type="checkbox" checked={tempoChange && ramp} disabled={!tempoChange} onChange={(e) => setRamp(e.target.checked)} /> then gradually to
              {nextTempo ? ` ${nextTempo} BPM` : ' the next tempo (none set yet)'}
            </label>
          </span>
        </Field>
        <Field label="Section marker">
          <span className="inline">
            <input value={section} list="section-names" placeholder="e.g. Chorus" onChange={(e) => setSection(e.target.value)} />
            <datalist id="section-names">
              {SECTION_SUGGESTIONS.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </span>
        </Field>
        <Field label="Repeats">
          <span className="inline">
            <label className="check">
              <input type="checkbox" checked={repeatStart} onChange={(e) => setRepeatStart(e.target.checked)} /> start repeat (bar {from + 1})
            </label>
            <label className="check">
              <input type="checkbox" checked={repeatEnd > 1} onChange={(e) => setRepeatEnd(e.target.checked ? 2 : 0)} /> end repeat (bar {to + 1}), play
            </label>
            <input
              type="number"
              min={2}
              max={16}
              value={Math.max(2, repeatEnd)}
              disabled={repeatEnd < 2}
              onChange={(e) => setRepeatEnd(Math.max(2, Number(e.target.value)))}
            />
            <span>times</span>
          </span>
        </Field>
        <Field label="Alternate ending">
          <span className="inline">
            {[1, 2, 3, 4].map((n) => (
              <label className="check" key={n}>
                <input
                  type="checkbox"
                  checked={endings.includes(n)}
                  onChange={(e) => setEndings(e.target.checked ? [...endings, n].sort() : endings.filter((x) => x !== n))}
                />{' '}
                {n}.
              </label>
            ))}
          </span>
        </Field>
        <Field label="Jump targets" hint={`Marks on bar ${from + 1} that jumps lead to.`}>
          <span className="inline">
            {DIRECTIONS.filter((d) => d.kind === 'target').map((d) => (
              <label className="check" key={d.id}>
                <input
                  type="checkbox"
                  checked={targets.includes(d.id)}
                  onChange={(e) => setTargets(e.target.checked ? [...targets, d.id] : targets.filter((x) => x !== d.id))}
                />{' '}
                {d.label}
              </label>
            ))}
          </span>
        </Field>
        <Field label="Jump" hint={`At the end of bar ${to + 1}; playback follows it.`}>
          <select value={jump} onChange={(e) => setJump(e.target.value as Direction | '')}>
            <option value="">None</option>
            {DIRECTIONS.filter((d) => d.kind === 'jump').map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </Field>
        {from === 0 && (
          <Field label="Pickup bar">
            <label className="check">
              <input type="checkbox" checked={pickup} onChange={(e) => setPickup(e.target.checked)} /> the first bar is a pickup (as long as its notes)
            </label>
          </Field>
        )}
        <Field label="Swing feel">
          <span className="inline">
            <select value={feel} onChange={(e) => setFeel(e.target.value as '')}>
              <option value="">Straight</option>
              {SWINGS.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
            <span className="hint">carries on until the next change</span>
          </span>
        </Field>
        <Field label="Bar line">
          <label className="check">
            <input type="checkbox" checked={doubleBar} onChange={(e) => setDoubleBar(e.target.checked)} /> double bar line at the end
          </label>
        </Field>
        <Field label="Layout">
          <label className="check">
            <input
              type="checkbox"
              checked={lineBreak}
              disabled={from === 0}
              onChange={(e) => {
                setLineBreak(e.target.checked);
                if (e.target.checked) setNoBreak(false);
              }}
            />{' '}
            start a new line at this bar (Enter)
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={noBreak}
              disabled={from === 0}
              onChange={(e) => {
                setNoBreak(e.target.checked);
                if (e.target.checked) setLineBreak(false);
              }}
            />{' '}
            keep this bar on the line of the bar before it (Shift+Enter)
          </label>
        </Field>
      </div>
    </Dialog>
  );
}
