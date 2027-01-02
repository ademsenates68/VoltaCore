import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/shared/balance';
import { closestSite, HARBOR_MAP, mapValidationErrors, spawnCells } from '../src/shared/map';
import { createMatch, createPracticeMatch, tickGame } from '../src/shared/simulation';
import { TUTORIAL_DURATION_SECONDS, tutorialStepIndex } from '../src/shared/tutorial';

describe('Stage 6 maps and practice modes', () => {
  it('validates Liman dimensions and uses its map-specific spawn', () => {
    expect(mapValidationErrors(HARBOR_MAP)).toEqual([]);
    const match = createMatch('KOR', 2, 'easy', 'harbor');
    expect(match.mapId).toBe('harbor');
    const attackerSpawns = spawnCells('harbor').attackers;
    const center = attackerSpawns[Math.floor(attackerSpawns.length / 2)]!;
    expect(match.players.find(player => player.human)).toMatchObject({ x: center.x - 1, y: center.y });
  });

  it('advances tutorial objectives only from simulated movement, hits, skill use, and Core planting', () => {
    expect(TUTORIAL_DURATION_SECONDS).toBe(90);
    const state = createPracticeMatch('KOR', 'market', 'tutorial');
    const human = state.players.find(player => player.human)!;
    expect(tutorialStepIndex(state)).toBe(0);

    for (let frame = 0; frame < BALANCE.tickRate * 2; frame++) {
      tickGame(state, { moveX: 0, moveY: -1, aimX: human.x, aimY: human.y - 5 });
    }
    expect(tutorialStepIndex(state)).toBeGreaterThanOrEqual(1);

    const target = state.players.find(player => player.team !== human.team)!;
    tickGame(state, { moveX: 0, moveY: 0, fire: true, aimX: target.x, aimY: target.y });
    expect(human.shotsFired).toBe(1);
    expect(human.matchDamageDealt).toBeGreaterThan(0);
    expect(human.precisionHits).toBeGreaterThan(0);

    tickGame(state, { moveX: 0, moveY: 0, skill1: true, aimX: human.x + 4, aimY: human.y });
    expect(human.skillCasts).toBe(1);

    const site = closestSite(human, state.mapId);
    human.x = site.x;
    human.y = site.y;
    state.core.x = site.x;
    state.core.y = site.y;
    for (let frame = 0; frame <= BALANCE.round.plant * BALANCE.tickRate; frame++) {
      tickGame(state, { moveX: 0, moveY: 0, interact: true, aimX: site.x, aimY: site.y });
    }
    expect(state.core.status).toBe('planted');
    expect(tutorialStepIndex(state)).toBe(5);
  });

  it('keeps the training range alive and supports repeatable runs', () => {
    const first = createPracticeMatch('KOR', 'harbor', 'range');
    const again = createPracticeMatch('KOR', 'harbor', 'range');
    const target = first.players.find(player => player.team !== first.players.find(actor => actor.human)!.team)!;
    const targetPositions = first.players.filter(player => player.team !== first.players.find(actor => actor.human)!.team)
      .map(player => `${player.x},${player.y}`);
    expect(first.trainingMode).toBe('range');
    expect(target.isBot).toBe(true);
    expect(new Set(targetPositions).size).toBe(3);
    for (let frame = 0; frame < BALANCE.round.duration * BALANCE.tickRate; frame++) {
      tickGame(first, { moveX: 0, moveY: 0, aimX: target.x, aimY: target.y });
    }
    expect(first.phase).toBe('active');
    expect(again.phase).toBe('active');
  });
});
