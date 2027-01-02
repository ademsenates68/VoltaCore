import { BALANCE } from './balance';
import { distance, spawnCells } from './map';
import type { MatchState } from './model';

export const TUTORIAL_DURATION_SECONDS = BALANCE.tutorial.durationSeconds;

export function tutorialStepIndex(state: MatchState): number {
  const player = state.players.find(actor => actor.human);
  if (!player) return 0;
  const spawns = spawnCells(state.mapId).attackers;
  const start = spawns[Math.floor(spawns.length / 2)]!;
  if (distance(player, start) < BALANCE.tutorial.movementDistance) return 0;
  if (player.shotsFired < 1) return 1;
  if ((player.precisionHits ?? 0) < 1) return 2;
  if ((player.skillCasts ?? 0) < 1) return 3;
  return state.core.status === 'planted' ? 5 : 4;
}

export const TUTORIAL_STEP_COUNT = 5;
