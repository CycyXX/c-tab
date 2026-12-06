import type { Direction } from './types';

export interface DirectionInfo {
  id: Direction;
  /** As printed in the score. */
  label: string;
  /** Targets mark a place; jumps send playback to one. */
  kind: 'target' | 'jump';
}

export const DIRECTIONS: DirectionInfo[] = [
  { id: 'segno', label: 'Segno', kind: 'target' },
  { id: 'segnoSegno', label: 'Segno Segno', kind: 'target' },
  { id: 'coda', label: 'Coda', kind: 'target' },
  { id: 'doubleCoda', label: 'Double Coda', kind: 'target' },
  { id: 'fine', label: 'Fine', kind: 'target' },
  { id: 'daCapo', label: 'D.C.', kind: 'jump' },
  { id: 'daCapoAlCoda', label: 'D.C. al Coda', kind: 'jump' },
  { id: 'daCapoAlDoubleCoda', label: 'D.C. al Double Coda', kind: 'jump' },
  { id: 'daCapoAlFine', label: 'D.C. al Fine', kind: 'jump' },
  { id: 'dalSegno', label: 'D.S.', kind: 'jump' },
  { id: 'dalSegnoAlCoda', label: 'D.S. al Coda', kind: 'jump' },
  { id: 'dalSegnoAlDoubleCoda', label: 'D.S. al Double Coda', kind: 'jump' },
  { id: 'dalSegnoAlFine', label: 'D.S. al Fine', kind: 'jump' },
  { id: 'dalSegnoSegno', label: 'D.S.S.', kind: 'jump' },
  { id: 'dalSegnoSegnoAlCoda', label: 'D.S.S. al Coda', kind: 'jump' },
  { id: 'dalSegnoSegnoAlDoubleCoda', label: 'D.S.S. al Double Coda', kind: 'jump' },
  { id: 'dalSegnoSegnoAlFine', label: 'D.S.S. al Fine', kind: 'jump' },
  { id: 'toCoda', label: 'To Coda', kind: 'jump' },
  { id: 'toDoubleCoda', label: 'To Double Coda', kind: 'jump' },
];

export const DIRECTION_IDS = new Set<string>(DIRECTIONS.map((d) => d.id));

export function directionLabel(id: Direction): string {
  return DIRECTIONS.find((d) => d.id === id)?.label ?? id;
}
