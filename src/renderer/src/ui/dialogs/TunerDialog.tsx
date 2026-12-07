import { useEffect, useRef, useState } from 'react';
import { getState } from '../../editor/store';
import { detectPitch, nearestNote, nearestString } from '../../engine/pitchDetect';
import { pitchName } from '../../model/pitch';
import { Dialog } from './Dialog';

interface Reading {
  hz: number;
  midi: number;
  cents: number;
}

/** In tune within this many cents. */
const IN_TUNE = 3;
const READINGS = 5;

/** Tools > Tuner: listens to the microphone and shows the note, how far off it is, and the nearest string. */
export function TunerDialog() {
  const track = getState().song.tracks[getState().cursor.track];
  const strings = track.kind === 'drums' ? [] : track.tuning;
  const capo = track.kind === 'drums' ? 0 : track.capo;
  const [a4, setA4] = useState(440);
  const [reading, setReading] = useState<Reading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const a4Ref = useRef(a4);
  a4Ref.current = a4;

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let timer = 0;
    const recent: number[] = [];
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        if (stopped) return;
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 4096;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const frame = new Float32Array(analyser.fftSize);
        setListening(true);
        let quiet = 0;
        timer = window.setInterval(() => {
          analyser.getFloatTimeDomainData(frame);
          const d = detectPitch(frame, ctx!.sampleRate);
          if (!d || d.clarity < 0.85) {
            // Keep the last reading on screen for a moment after the note fades.
            if (++quiet > 15) setReading(null);
            recent.length = 0;
            return;
          }
          quiet = 0;
          // Median of the last few readings: steady, without lagging behind a new string.
          if (recent.length && Math.abs(1200 * Math.log2(d.hz / recent[recent.length - 1])) > 50) recent.length = 0;
          recent.push(d.hz);
          if (recent.length > READINGS) recent.shift();
          const hz = [...recent].sort((x, y) => x - y)[Math.floor(recent.length / 2)];
          const { midi, cents } = nearestNote(hz, a4Ref.current);
          setReading({ hz, midi, cents });
        }, 60);
      } catch (e) {
        const name = (e as Error).name;
        setError(
          name === 'NotAllowedError'
            ? 'C-Tab may not use the microphone. Allow it in Windows Settings > Privacy & security > Microphone ("Let desktop apps access your microphone").'
            : name === 'NotFoundError'
              ? 'No microphone found. Connect one (or your audio interface) and open the tuner again.'
              : `The microphone could not be opened: ${(e as Error).message}`,
        );
      }
    })();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close();
    };
  }, []);

  const near = reading && strings.length ? nearestString(strings, capo, reading.hz, a4) : null;
  // Against the nearest string when it is close (tuning a string), else against the nearest note.
  const target = near && Math.abs(near.cents) < 150 ? { name: pitchName(strings[near.string] + capo), cents: near.cents } : null;
  const shown = target ?? (reading ? { name: pitchName(reading.midi), cents: reading.cents } : null);
  const cents = shown ? Math.max(-50, Math.min(50, shown.cents)) : 0;
  const inTune = !!shown && Math.abs(shown.cents) <= IN_TUNE;

  return (
    <Dialog title="Tuner" okLabel="Close" onOk={() => undefined} noCancel>
      {error ? (
        <p className="warn-text">{error}</p>
      ) : (
        <div className="tuner">
          <div className={`tuner-note ${inTune ? 'in-tune' : ''}`}>{shown ? shown.name : listening ? '–' : '…'}</div>
          <div className="tuner-meter" aria-label="Cents off">
            <div className="tuner-scale">
              {[-50, -25, 0, 25, 50].map((c) => (
                <span key={c} style={{ left: `${50 + c}%` }}>
                  {c > 0 ? `+${c}` : c}
                </span>
              ))}
            </div>
            <div className="tuner-zone" />
            {shown && <div className={`tuner-needle ${inTune ? 'in-tune' : ''}`} style={{ left: `${50 + cents}%` }} />}
          </div>
          <div className="tuner-info">
            {shown ? (
              <>
                {shown.cents > 0 ? '+' : ''}
                {shown.cents.toFixed(0)} cents{' '}
                {inTune ? '· in tune' : shown.cents < 0 ? '· tune up' : '· tune down'} · {reading!.hz.toFixed(1)} Hz
              </>
            ) : listening ? (
              'Play a single string'
            ) : (
              'Opening the microphone…'
            )}
          </div>
          {strings.length > 0 && (
            <div className="tuner-strings" title={`Strings of ${track.name}${capo ? `, capo ${capo}` : ''}`}>
              {[...strings.keys()].reverse().map((s) => (
                <span key={s} className={`tuner-string ${near?.string === s && target ? (inTune ? 'in-tune' : 'active') : ''}`}>
                  {pitchName(strings[s] + capo)}
                </span>
              ))}
            </div>
          )}
          <label className="inline tuner-a4">
            A4 =
            <input type="number" min={415} max={466} value={a4} onChange={(e) => setA4(Math.max(415, Math.min(466, Number(e.target.value) || 440)))} />
            Hz
          </label>
        </div>
      )}
    </Dialog>
  );
}
