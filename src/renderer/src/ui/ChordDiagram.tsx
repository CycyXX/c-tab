import type { ChordShape } from '../model/types';

/**
 * A small chord diagram: strings run top to bottom of the neck, lowest string on the left,
 * with x (not played) and o (open) above the nut.
 */
export function ChordDiagram({ shape, width = 64 }: { shape: ChordShape; width?: number }) {
  const n = shape.frets.length;
  const first = shape.firstFret ?? 1;
  const rows = 5;
  const left = 10;
  const top = 14;
  const gap = (width - left - 6) / Math.max(1, n - 1);
  const fretH = 11;
  const height = top + rows * fretH + 4;
  // Lowest string (last index) on the left.
  const x = (string: number) => left + (n - 1 - string) * gap;
  return (
    <svg className="chord-diagram" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {first > 1 ? (
        <text x={0} y={top + fretH - 2} className="fret-no">
          {first}
        </text>
      ) : (
        <rect x={left} y={top - 2} width={gap * (n - 1)} height={3} className="nut" />
      )}
      {Array.from({ length: rows + 1 }, (_, r) => (
        <line key={`f${r}`} x1={left} x2={left + gap * (n - 1)} y1={top + r * fretH} y2={top + r * fretH} className="grid" />
      ))}
      {shape.frets.map((_, s) => (
        <line key={`s${s}`} x1={x(s)} x2={x(s)} y1={top} y2={top + rows * fretH} className="grid" />
      ))}
      {shape.frets.map((f, s) => {
        if (f < 0)
          return (
            <text key={s} x={x(s)} y={top - 5} className="mark" textAnchor="middle">
              ×
            </text>
          );
        if (f === 0) return <circle key={s} cx={x(s)} cy={top - 8} r={2.6} className="open" />;
        const row = f - first;
        if (row < 0 || row >= rows) return null;
        return <circle key={s} cx={x(s)} cy={top + row * fretH + fretH / 2} r={Math.min(4, gap / 2.4)} className="dot" />;
      })}
    </svg>
  );
}
