import { useState } from 'react';
import { runtime } from '../../app/runtime';
import { getState, setState } from '../../editor/store';
import { Dialog, Field, closeDialog } from './Dialog';
import { saveSetting } from './MiscDialogs';

const pct = (v: number) => Math.round(v * 100);
const clampPct = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number.isFinite(v) ? v : lo)));

/**
 * Speed trainer: loops the selection (or the bar at the cursor), starting slow and playing
 * each pass a little faster up to the target speed.
 */
export function TrainerDialog() {
  const t = getState().play.trainer;
  const [from, setFrom] = useState(pct(t.from));
  const [to, setTo] = useState(pct(t.to));
  const [step, setStep] = useState(pct(t.step));

  const start = () => {
    const f = clampPct(from, 25, 200);
    const trainer = { on: true, from: f / 100, to: clampPct(to, f, 200) / 100, step: clampPct(step, 1, 50) / 100 };
    const play = getState().play;
    setState({ play: { ...play, trainer, loop: true, speed: trainer.from } });
    void saveSetting('trainer', { from: trainer.from, to: trainer.to, step: trainer.step });
    closeDialog();
    const player = runtime.player;
    if (!player) return;
    player.applyOptions();
    player.applyLoopRange();
    if (play.playing) player.jumpToCursorBar();
    else player.toggle();
    setState({ status: `Speed trainer: ${pct(trainer.from)} %, up to ${pct(trainer.to)} %` });
  };

  const footer = t.on ? (
    <button
      onClick={() => {
        setState({ play: { ...getState().play, trainer: { ...t, on: false } } });
        setState({ status: 'Speed trainer off' });
        closeDialog();
      }}
    >
      Turn off
    </button>
  ) : null;

  return (
    <Dialog
      title="Speed Trainer"
      okLabel="Start"
      footer={footer}
      onOk={() => {
        start();
        return false;
      }}
    >
      <p className="hint">
        Loops the selected bars (or the bar at the cursor). Each time the loop starts over, it plays a little faster, up to the
        target speed.
      </p>
      <Field label="Start at">
        <span>
          <input type="number" min={25} max={200} step={5} value={from} onChange={(e) => setFrom(Number(e.target.value))} data-autofocus /> %
        </span>
      </Field>
      <Field label="Up to">
        <span>
          <input type="number" min={25} max={200} step={5} value={to} onChange={(e) => setTo(Number(e.target.value))} /> %
        </span>
      </Field>
      <Field label="Faster each pass by">
        <span>
          <input type="number" min={1} max={50} value={step} onChange={(e) => setStep(Number(e.target.value))} /> %
        </span>
      </Field>
    </Dialog>
  );
}
