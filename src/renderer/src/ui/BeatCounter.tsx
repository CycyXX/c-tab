import { useEffect, useState } from 'react';
import { runtime } from '../app/runtime';
import { useEditor } from '../editor/store';

/**
 * Visual metronome, over the corner of the score while playing: the bar being played and a
 * light for each beat (the first one in the accent colour).
 */
export function BeatCounter() {
  const playing = useEditor((s) => s.play.playing);
  const [pos, setPos] = useState<{ bar: number; beat: number; beats: number } | null>(null);
  useEffect(() => {
    if (!playing) {
      setPos(null);
      return;
    }
    let raf = 0;
    let last = '';
    const frame = () => {
      const p = runtime.player?.beatPosition() ?? null;
      const key = p ? `${p.bar}:${p.beat}:${p.beats}` : '';
      if (key !== last) {
        last = key;
        setPos(p);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  if (!playing || !pos) return null;
  return (
    <div className="beat-counter" aria-hidden="true">
      <span className="bar-no">{pos.bar + 1}</span>
      {Array.from({ length: Math.min(pos.beats, 12) }, (_, i) => (
        <span key={i} className={`beat-dot${pos.beat === i ? (i === 0 ? ' on first' : ' on') : ''}`} />
      ))}
    </div>
  );
}
