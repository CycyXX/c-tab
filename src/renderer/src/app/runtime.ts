import type { ScoreView } from '../engine/scoreView';
import type { Player } from '../engine/player';

/** Singletons created when the score area mounts. */
export const runtime: { view: ScoreView | null; player: Player | null } = {
  view: null,
  player: null,
};
