import { selectTrack, updateTrack, type TrackPatch } from '../editor/commands';
import { setState, useEditor } from '../editor/store';
import { EQ_RANGE_DB, trackEffects } from '../model/instruments';
import type { Track } from '../model/types';
import { PanelClose } from './PanelClose';

const pct = (v: number) => `${Math.round(v * 100)} %`;
const panText = (p: number) => (Math.abs(p) < 0.005 ? 'C' : `${p < 0 ? 'L' : 'R'}${Math.round(Math.abs(p) * 100)}`);

/** A labelled slider for 0..1 values; double-click resets it. */
function Knob({
  label,
  value,
  min = 0,
  max = 1,
  reset,
  text,
  title,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  reset: number;
  text: string;
  title: string;
  onChange: (v: number) => void;
}) {
  const scale = max - min > 2 ? 1 : 100;
  return (
    <label className="mx-row" title={`${title} (double-click to reset)`}>
      <span className="mx-label">{label}</span>
      <input
        type="range"
        min={min * scale}
        max={max * scale}
        step={1}
        value={Math.round(value * scale)}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value) / scale)}
        onDoubleClick={() => onChange(reset)}
      />
      <span className="mx-value">{text}</span>
    </label>
  );
}

function Strip({ track, index, current }: { track: Track; index: number; current: boolean }) {
  const fx = trackEffects(track);
  const drums = track.kind === 'drums';
  // One undo step per slider drag (same merge key while dragging).
  const set = (patch: TrackPatch, label: string, key: string) => updateTrack(index, patch, label, `mx-${key}-${index}`);
  const eqBand = (band: 'low' | 'mid' | 'high', v: number) => {
    const eq = { ...fx.eq, [band]: v };
    set({ eq: eq.low || eq.mid || eq.high ? eq : undefined }, 'EQ', `eq${band}`);
  };
  return (
    <div className={`mx-strip ${current ? 'current' : ''}`} style={{ borderTopColor: track.color }}>
      <div className="mx-head">
        <button className="mx-name" title="Edit this track (double-click for its properties)" onClick={() => selectTrack(index)} onDoubleClick={() => setState({ dialog: { type: 'track', track: index } })}>
          {track.name}
        </button>
        <button className={`ms ${track.mute ? 'on mute' : ''}`} title="Mute" onClick={() => updateTrack(index, { mute: !track.mute }, 'Mute')}>
          M
        </button>
        <button className={`ms ${track.solo ? 'on solo' : ''}`} title="Solo" onClick={() => updateTrack(index, { solo: !track.solo }, 'Solo')}>
          S
        </button>
      </div>
      <div className="mx-body">
        <label className="mx-fader" title="Volume (double-click to reset)">
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(track.volume * 100)}
            aria-label="Volume"
            onChange={(e) => set({ volume: Number(e.target.value) / 100 }, 'Volume', 'vol')}
            onDoubleClick={() => set({ volume: 0.8 }, 'Volume', 'vol')}
          />
          <span className="mx-value">{pct(track.volume)}</span>
        </label>
        <div className="mx-knobs">
          <Knob label="Pan" value={track.pan} min={-1} max={1} reset={0} text={panText(track.pan)} title="Pan" onChange={(v) => set({ pan: v }, 'Pan', 'pan')} />
          {!drums && (
            <Knob
              label="Drive"
              value={fx.drive}
              reset={0}
              text={fx.drive > 0 ? pct(fx.drive) : 'Off'}
              title="Amp drive: a guitar amp and cabinet, from a warm edge to high gain"
              onChange={(v) => set({ drive: v > 0 ? v : undefined }, 'Amp drive', 'drive')}
            />
          )}
          {!drums && (
            <Knob
              label="Double"
              value={fx.double}
              reset={0}
              text={fx.double > 0 ? pct(fx.double) : 'Off'}
              title="Double-tracking: a second, looser take on the right side"
              onChange={(v) => set({ double: v > 0 ? v : undefined }, 'Double', 'double')}
            />
          )}
          <Knob label="Reverb" value={fx.reverb} reset={0.25} text={pct(fx.reverb)} title="Reverb send" onChange={(v) => set({ reverb: v }, 'Reverb', 'rev')} />
          <Knob label="Delay" value={fx.delay} reset={0} text={pct(fx.delay)} title={`Delay (${fx.delayTime}, set the time in the track dialog)`} onChange={(v) => set({ delay: v }, 'Delay', 'dly')} />
          <div className="mx-eq" title="EQ: low shelf 200 Hz, mid 1 kHz, high shelf 3 kHz (double-click a band to reset)">
            {(['low', 'mid', 'high'] as const).map((b) => (
              <label key={b}>
                <input
                  type="range"
                  min={-EQ_RANGE_DB}
                  max={EQ_RANGE_DB}
                  step={1}
                  value={fx.eq[b]}
                  aria-label={`EQ ${b}`}
                  onChange={(e) => eqBand(b, Number(e.target.value))}
                  onDoubleClick={() => eqBand(b, 0)}
                />
                <span>
                  {b[0].toUpperCase()} {fx.eq[b] > 0 ? `+${fx.eq[b]}` : fx.eq[b]}
                </span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Alt+X: every track's volume, pan, mute/solo and effects side by side. Changes are heard at once. */
export function Mixer() {
  const tracks = useEditor((s) => s.song.tracks);
  const current = useEditor((s) => s.cursor.track);
  return (
    <div className="mixer-panel">
      <div className="mixer" role="region" aria-label="Mixer">
        {tracks.map((t, i) => (
          <Strip key={t.id} track={t} index={i} current={i === current} />
        ))}
      </div>
      <PanelClose command="view.mixer" name="the mixer" />
    </div>
  );
}
