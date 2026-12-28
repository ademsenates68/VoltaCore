import { describe, expect, it } from 'vitest';
import { BALANCE, type Hero } from '../src/shared/balance';
import { applyDamage, confirmHeroSelection, createMatch, tickGame, visibleEffects, visibleEnemies } from '../src/shared/simulation';
import type { BotDifficulty, MatchState, PlayerState } from '../src/shared/model';

function activeMatch(hero: Hero = 'KOR', difficulty: BotDifficulty = 'easy'): MatchState {
  const state = createMatch(hero, 2, difficulty);
  confirmHeroSelection(state);
  state.phase = 'active';
  state.phaseTime = state.roundTime;
  state.roundTime = 60;
  return state;
}

function human(state: MatchState): PlayerState {
  return state.players.find(player => player.human)!;
}

function quiet(state: MatchState, keep: PlayerState[]): void {
  state.players.forEach(player => {
    if (!keep.includes(player)) player.alive = false;
    player.ammo = BALANCE.heroes[player.hero].magazine;
    player.reload = 60;
  });
}

describe('offline match simulation', () => {
  it('creates six actors and labels every bot', () => {
    const state = createMatch('SIS', 1);
    expect(state.players).toHaveLength(6);
    expect(state.players.filter(player => !player.human)).toHaveLength(5);
    expect(state.players.filter(player => !player.human).every(player => player.name.includes('BOT'))).toBe(true);
    expect(human(state).hero).toBe('SIS');
  });

  it('moves on the tile grid, respects walls, and keeps prep movement within spawn bounds', () => {
    const state = activeMatch();
    const actor = human(state);
    quiet(state, [actor]);
    actor.x = 10.5; actor.y = 9.5;
    tickGame(state, { moveX: 1, moveY: 0, aimX: actor.x, aimY: actor.y }, 1);
    expect(actor.x).toBeCloseTo(15.5);

    actor.x = 8.5; actor.y = 9.5;
    tickGame(state, { moveX: -1, moveY: 0, aimX: actor.x, aimY: actor.y }, 1);
    expect(actor.x).toBeGreaterThanOrEqual(8.28);

    const preparation = createMatch('KOR', 2);
    confirmHeroSelection(preparation);
    const spawner = human(preparation);
    for (let tick = 0; tick < 45; tick++) {
      tickGame(preparation, { moveX: -1, moveY: 0, aimX: spawner.x, aimY: spawner.y });
    }
    expect(Math.hypot(spawner.x - 15.5, spawner.y - 19.5)).toBeLessThanOrEqual(4);
    expect(preparation.phase).toBe('preparation');
  });

  it('applies precise and ordinary damage at the correct rates', () => {
    for (const [offset, expected, precision] of [[0, 84, true], [0.2, 88, false]] as const) {
      const state = activeMatch();
      const shooter = human(state);
      const target = state.players.find(player => player.team !== shooter.team)!;
      quiet(state, [shooter, target]);
        shooter.x = 10.5; shooter.y = 9.5;
        target.x = 13.5; target.y = 9.5 + offset;
      target.hp = 100;
        shooter.ammo = 1; shooter.reload = 0;
      tickGame(state, { moveX: 0, moveY: 0, aimX: target.x, aimY: 9.5, fire: true });
      expect(target.hp).toBe(expected);
      expect(target.lastHitPrecision).toBe(precision);
      expect(shooter.hitConfirmPrecision).toBe(precision);
      expect(shooter.hitConfirm).toBeGreaterThan(0);
    }
  });

  it('returns both teams to the randomly assigned starting sides for a fifth round', () => {
    const state = createMatch('KOR', 2);
    state.round = 4;
    state.attackers = state.startingAttackers === 'sun' ? 'moon' : 'sun';
    state.score = { sun: 2, moon: 2 };
    state.phase = 'round-result';
    state.phaseTime = 0;

    tickGame(state, { moveX: 0, moveY: 0, aimX: 0, aimY: 0 });

    expect(state.round).toBe(5);
    expect(state.attackers).toBe(state.startingAttackers);
  });

  it('filters hidden enemy deployables from the renderable effects projection', () => {
    const state = activeMatch();
    const viewer = human(state);
    const enemyTeam: PlayerState['team'] = viewer.team === 'sun' ? 'moon' : 'sun';
    const farY = viewer.y < 10 ? 19.5 : 1.5;
    const visibleSmoke = { x: viewer.x + 1, y: viewer.y, kind: 'smoke' as const, radius: 2, duration: 5, ownerTeam: enemyTeam };
    const hiddenTurret = { x: 15.5, y: farY, kind: 'turret' as const, radius: 0.35, duration: 10, ownerTeam: enemyTeam, hp: 300 };
    const friendlySmoke = { x: 15.5, y: farY, kind: 'smoke' as const, radius: 2, duration: 5, ownerTeam: viewer.team };
    const enemyTrap = { x: viewer.x + 1, y: viewer.y, kind: 'trap' as const, radius: 0.18, duration: 60, ownerTeam: enemyTeam };
    state.players.forEach(player => { player.alive = player === viewer; });
    state.smokeFields = [visibleSmoke, hiddenTurret, friendlySmoke, enemyTrap];

    expect(visibleEffects(state, viewer.team)).toEqual([visibleSmoke, friendlySmoke]);
  });

  it('plants after three uninterrupted seconds and defuses after four', () => {
    const planting = activeMatch();
    planting.attackers = 'sun';
    const planter = human(planting);
    const defender = planting.players.find(player => player.team === 'moon')!;
    quiet(planting, [planter, defender]);
    planting.core = { status: 'carried', carrierId: planter.id, x: 3.5, y: 4.5, fuse: 0, defuseProgress: 0 };
    planter.x = 3.5; planter.y = 4.5;
    expect(planting.core.carrierId).toBe(planter.id);
    tickGame(planting, { moveX: 0, moveY: 0, aimX: 3.5, aimY: 4.5, interact: true });
    expect(planter.plantProgress).toBeGreaterThan(0);
    for (let tick = 1; tick < BALANCE.round.plant * BALANCE.tickRate; tick++) {
      tickGame(planting, { moveX: 0, moveY: 0, aimX: 3.5, aimY: 4.5, interact: true });
    }
    expect(planting.core.status).toBe('planted');

    const defusing = activeMatch();
    defusing.attackers = 'moon';
    const defuser = human(defusing);
    const attacker = defusing.players.find(player => player.team === 'moon')!;
    quiet(defusing, [defuser, attacker]);
    defuser.x = 15.5; defuser.y = 10.5;
    defusing.core = { status: 'planted', x: defuser.x, y: defuser.y, fuse: 20, defuseProgress: 0 };
    for (let tick = 0; tick < BALANCE.round.defuse * BALANCE.tickRate; tick++) {
      tickGame(defusing, { moveX: 0, moveY: 0, aimX: defuser.x, aimY: defuser.y, interact: true });
    }
    expect(defusing.phase).toBe('round-result');
    expect(defusing.roundWinner).toBe('sun');
  });

  it('allows an in-progress plant past timeout and keeps the defuse checkpoint', () => {
    const planting = activeMatch();
    planting.attackers = 'sun';
    const planter = human(planting);
    const defender = planting.players.find(player => player.team === 'moon')!;
    quiet(planting, [planter, defender]);
    planter.x = 3.5; planter.y = 4.5; planter.plantProgress = 2.99;
    planting.core = { status: 'carried', carrierId: planter.id, x: planter.x, y: planter.y, fuse: 0, defuseProgress: 0 };
    planting.roundTime = 0.01;
    tickGame(planting, { moveX: 0, moveY: 0, aimX: planter.x, aimY: planter.y, interact: true });
    expect(planting.core.status).toBe('planted');
    expect(planting.phase).toBe('active');

    const defusing = activeMatch();
    defusing.attackers = 'moon';
    const defuser = human(defusing);
    const attacker = defusing.players.find(player => player.team === 'moon')!;
    quiet(defusing, [defuser, attacker]);
    defuser.x = 15.5; defuser.y = 10.5;
    defusing.core = { status: 'planted', x: defuser.x, y: defuser.y, fuse: 20, defuseProgress: 0 };
    for (let tick = 0; tick < 75; tick++) {
      tickGame(defusing, { moveX: 0, moveY: 0, aimX: defuser.x, aimY: defuser.y, interact: true });
    }
    expect(defusing.core.defuseProgress).toBeGreaterThan(2);
    tickGame(defusing, { moveX: 0, moveY: 0, aimX: defuser.x, aimY: defuser.y });
    expect(defusing.core.defuseProgress).toBe(BALANCE.round.defuseCheckpoint);
  });

  it('awards timeout to defenders and resolves a simultaneous wipe deterministically', () => {
    const timeout = activeMatch();
    timeout.attackers = 'sun';
    timeout.roundTime = 0.001;
    tickGame(timeout, { moveX: 0, moveY: 0, aimX: 0, aimY: 0 });
    expect(timeout.roundWinner).toBe('moon');

    const wipe = activeMatch();
    wipe.attackers = 'sun';
    wipe.players.forEach(player => { player.alive = false; });
    tickGame(wipe, { moveX: 0, moveY: 0, aimX: 0, aimY: 0 });
    expect(wipe.roundWinner).toBe('moon');
    wipe.core.status = 'planted';
    wipe.phase = 'active';
    wipe.players.forEach(player => { player.alive = false; });
    tickGame(wipe, { moveX: 0, moveY: 0, aimX: 0, aimY: 0 });
    expect(wipe.roundWinner).toBe('sun');
  });

  it('lets a completed defuse win on the same tick as detonation', () => {
    const state = activeMatch();
    state.attackers = 'moon';
    const defuser = human(state);
    const attacker = state.players.find(player => player.team === 'moon')!;
    quiet(state, [defuser, attacker]);
    defuser.x = 15.5; defuser.y = 10.5;
    state.core = { status: 'planted', x: defuser.x, y: defuser.y, fuse: 1 / BALANCE.tickRate, defuseProgress: BALANCE.round.defuse - 1 / BALANCE.tickRate };
    tickGame(state, { moveX: 0, moveY: 0, aimX: defuser.x, aimY: defuser.y, interact: true });
    expect(state.roundWinner).toBe('sun');
  });

  it('drops the carried Core on death and lets an attacker pick it up', () => {
    const state = activeMatch();
    state.attackers = 'sun';
    const carrier = human(state);
    const shooter = state.players.find(player => player.team === 'moon')!;
    const ally = state.players.find(player => player.team === 'sun' && player !== carrier)!;
    quiet(state, [carrier, shooter, ally]);
    carrier.x = 10.5; carrier.y = 9.5; carrier.hp = 1;
    shooter.x = 12.5; shooter.y = 9.5;
    ally.x = 10.5; ally.y = 10.2;
    state.core = { status: 'carried', carrierId: carrier.id, x: carrier.x, y: carrier.y, fuse: 0, defuseProgress: 0 };
    applyDamage(state, carrier, 10, shooter);
    expect(carrier.alive).toBe(false);
    expect(state.core.status).toBe('dropped');
    expect(state.core.x).toBe(carrier.x);
    state.core.x = ally.x; state.core.y = ally.y;
    tickGame(state, { moveX: 0, moveY: 0, aimX: ally.x, aimY: ally.y });
    expect(state.core.status).toBe('carried');
    expect(state.core.carrierId).toBe(ally.id);
  });

  it('blocks shots and vision through deployable walls', () => {
    const state = activeMatch();
    const shooter = human(state);
    const target = state.players.find(player => player.team !== shooter.team)!;
    quiet(state, [shooter, target]);
    shooter.x = 10.5; shooter.y = 9.5;
    target.x = 13.5; target.y = 9.5;
    target.hp = 100;
    shooter.ammo = 1; shooter.reload = 0;
    state.smokeFields.push({ x: 12, y: 9.5, endX: 12, endY: 11, kind: 'wall', radius: 0.25, duration: 8, ownerTeam: target.team });
    tickGame(state, { moveX: 0, moveY: 0, aimX: target.x, aimY: target.y, fire: true });
    expect(target.hp).toBe(100);
    expect(visibleEnemies(state, shooter.team)).not.toContain(target);
  });

  it('blocks shots and vision through smoke while preserving SIS own-smoke vision', () => {
    const state = activeMatch();
    const shooter = human(state);
    const target = state.players.find(player => player.team !== shooter.team)!;
    quiet(state, [shooter, target]);
    shooter.x = 10.5; shooter.y = 9.5;
    target.x = 14.5; target.y = 9.5;
    target.hp = 100;
    state.smokeFields.push({
      x: 12.5, y: 9.5, kind: 'smoke', radius: 0.8, duration: 5,
      ownerTeam: target.team,
    });

    expect(visibleEnemies(state, shooter.team)).not.toContain(target);
    tickGame(state, { moveX: 0, moveY: 0, aimX: target.x, aimY: target.y, fire: true });
    expect(target.hp).toBe(100);

    const sisState = activeMatch();
    const sis = human(sisState);
    const sisTarget = sisState.players.find(player => player.team !== sis.team)!;
    quiet(sisState, [sis, sisTarget]);
    sis.hero = 'SIS';
    sis.x = 10.5; sis.y = 9.5;
    sisTarget.x = 12.5; sisTarget.y = 9.5;
    sisState.smokeFields.push({
      x: 10.5, y: 9.5, kind: 'smoke', radius: 2.5, duration: 5,
      ownerTeam: sis.team,
    });

    expect(visibleEnemies(sisState, sis.team)).toContain(sisTarget);
    sisState.smokeFields.push({
      x: 11.5, y: 9.5, kind: 'smoke', radius: 0.4, duration: 5,
      ownerTeam: sis.team,
    });
    expect(visibleEnemies(sisState, sis.team)).not.toContain(sisTarget);
  });

  it('runs the KOR, SIS, and KILIT skill effects and ultimate charge', () => {
    const kor = activeMatch();
    const korPlayer = human(kor);
    const korTarget = kor.players.find(actor => actor.team !== korPlayer.team)!;
    quiet(kor, [korPlayer, korTarget]);
    korPlayer.reload = 0;
    korTarget.reload = 0;
    korPlayer.x = 10.5; korPlayer.y = 9.5;
    korTarget.x = 12.5; korTarget.y = 9.5;
    tickGame(kor, { moveX: 0, moveY: 0, aimX: korTarget.x, aimY: korTarget.y, skill2: true });
    expect(korTarget.blind).toBeGreaterThan(1);
    korPlayer.ultimateCharge = BALANCE.ultimateCost.KOR;
    tickGame(kor, { moveX: 0, moveY: 0, aimX: korTarget.x, aimY: korTarget.y, ultimate: true });
    expect(korPlayer.ultimateTime).toBeGreaterThan(5);
    expect(korPlayer.ultimateCharge).toBe(0);

    const sis = activeMatch();
    const sisPlayer = human(sis);
    sisPlayer.hero = 'SIS';
    sisPlayer.smokeCharges = 2;
    sisPlayer.reload = 0;
    const sisTarget = sis.players.find(actor => actor.team !== sisPlayer.team)!;
    quiet(sis, [sisPlayer, sisTarget]);
    sisPlayer.reload = 0;
    sisTarget.reload = 0;
    sisPlayer.x = 10.5; sisPlayer.y = 9.5;
    sisTarget.x = 12.5; sisTarget.y = 9.5;
    sisTarget.hp = 100;
    tickGame(sis, { moveX: 0, moveY: 0, aimX: sisTarget.x, aimY: sisTarget.y, skill1: true });
    expect(sis.smokeFields.some(field => field.kind === 'smoke')).toBe(true);
    tickGame(sis, { moveX: 0, moveY: 0, aimX: sisTarget.x, aimY: sisTarget.y, skill2: true });
    for (let tick = 0; tick < BALANCE.tickRate; tick++) {
      tickGame(sis, { moveX: 0, moveY: 0, aimX: sisTarget.x, aimY: sisTarget.y });
    }
    expect(sisTarget.hp).toBeLessThan(100);

    const kilit = activeMatch();
    const kilitPlayer = human(kilit);
    kilitPlayer.hero = 'KILIT';
    kilitPlayer.reload = 0;
    const kilitTarget = kilit.players.find(actor => actor.team !== kilitPlayer.team)!;
    quiet(kilit, [kilitPlayer, kilitTarget]);
    kilitPlayer.reload = 0;
    kilitTarget.reload = 0;
    kilitPlayer.x = 10.5; kilitPlayer.y = 9.5;
    kilitTarget.x = 12.5; kilitTarget.y = 9.5;
    tickGame(kilit, { moveX: 0, moveY: 0, aimX: kilitTarget.x, aimY: kilitTarget.y, skill1: true });
    expect(kilit.smokeFields.some(field => field.kind === 'trap')).toBe(true);
    tickGame(kilit, { moveX: 0, moveY: 0, aimX: kilitTarget.x, aimY: kilitTarget.y });
    expect(kilitTarget.rooted).toBeGreaterThan(1);
    expect(visibleEnemies(kilit, kilitPlayer.team)).toContain(kilitTarget);
  });

  it('does not spend SIS ultimate charge when the selected point is out of range', () => {
    const state = activeMatch();
    const actor = human(state);
    quiet(state, [actor]);
    actor.hero = 'SIS';
    actor.reload = 0;
    actor.ultimateCharge = BALANCE.ultimateCost.SIS;

    tickGame(state, {
      moveX: 0, moveY: 0, aimX: actor.x + BALANCE.skills.sisBlackout.range + 1, aimY: actor.y, ultimate: true,
    });

    expect(actor.ultimateCharge).toBe(BALANCE.ultimateCost.SIS);
    expect(state.smokeFields.some(field => field.kind === 'blackout')).toBe(false);
  });

  it('lets a KILIT shot fire when a wall placement is out of range', () => {
    const state = activeMatch();
    const shooter = human(state);
    const target = state.players.find(player => player.team !== shooter.team)!;
    quiet(state, [shooter, target]);
    shooter.hero = 'KILIT';
    shooter.x = 10.5; shooter.y = 9.5;
    shooter.ammo = 1; shooter.reload = 0;
    target.x = 13.5; target.y = 9.5; target.hp = 100;

    tickGame(state, { moveX: 0, moveY: 0, aimX: 17.5, aimY: 9.5, skill2: true, fire: true });

    expect(state.smokeFields.some(field => field.kind === 'wall')).toBe(false);
    expect(target.hp).toBeLessThan(100);
  });

  it('stops KILIT turret fire at a visible target when a wall blocks its line of sight', () => {
    const state = activeMatch();
    const humanPlayer = human(state);
    const target = state.players.find(player => player.team !== humanPlayer.team)!;
    quiet(state, [humanPlayer, target]);
    humanPlayer.x = 14.5; humanPlayer.y = 8.5;
    target.x = 14.5; target.y = 9.5; target.hp = 100;
    const team = humanPlayer.team === 'sun' ? 'moon' : 'sun';
    state.smokeFields.push(
      { x: 10.5, y: 9.5, kind: 'turret', radius: 0.35, duration: 10, ownerTeam: team, hp: 300, fireCooldown: 0 },
      { x: 12.5, y: 9.5, endX: 12.5, endY: 11.5, kind: 'wall', radius: 0.25, duration: 8, ownerTeam: target.team },
    );

    tickGame(state, { moveX: 0, moveY: 0, aimX: humanPlayer.x, aimY: humanPlayer.y });

    expect(target.hp).toBe(100);
  });

  it('lets players damage and destroy a visible enemy turret', () => {
    const state = activeMatch();
    const shooter = human(state);
    const target = state.players.find(player => player.team !== shooter.team)!;
    quiet(state, [shooter, target]);
    shooter.x = 10.5; shooter.y = 9.5; shooter.ammo = 1; shooter.reload = 0;
    target.x = 14.5; target.y = 9.5; target.hp = 100;
    const turret = { x: 12.5, y: 9.5, kind: 'turret' as const, radius: 0.35, duration: 10, ownerTeam: target.team, hp: 12 };
    state.smokeFields.push(turret);

    tickGame(state, { moveX: 0, moveY: 0, aimX: target.x, aimY: target.y, fire: true });

    expect(state.smokeFields).not.toContain(turret);
    expect(target.hp).toBe(100);
  });

  it('shares only valid team vision and applies bush concealment', () => {
    const state = activeMatch();
    const friendly = human(state);
    const ally = state.players.find(player => player.team === friendly.team && player !== friendly)!;
    const enemy = state.players.find(player => player.team !== friendly.team)!;
    quiet(state, [friendly, ally, enemy]);
    friendly.x = 1.5; friendly.y = 10.5;
    ally.x = 1.5; ally.y = 11.5;
    enemy.x = 3.5; enemy.y = 10.5;
    expect(visibleEnemies(state, friendly.team)).toContain(enemy);
    friendly.x = 6.5; friendly.y = 10.5;
    ally.x = 6.5; ally.y = 11.5;
    enemy.shotReveal = 0;
    expect(visibleEnemies(state, friendly.team)).not.toContain(enemy);
    enemy.shotReveal = 1;
    expect(visibleEnemies(state, friendly.team)).toContain(enemy);
  });

  it('reloads an empty magazine and permits Echo once per round while dead', () => {
    const state = activeMatch();
    const actor = human(state);
    actor.alive = false;
    for (let tick = 0; tick < BALANCE.echo.warning * BALANCE.tickRate; tick++) {
      tickGame(state, { moveX: 0, moveY: 0, aimX: 0, aimY: 0, echo: { x: 15.5, y: 10.5 } });
    }
    expect(actor.echoUsed).toBe(true);
    expect(state.echoMarkers).toHaveLength(1);

    const botEcho = activeMatch();
    const teammate = human(botEcho);
    const deadBot = botEcho.players.find(player => !player.human && player.team === teammate.team)!;
    deadBot.alive = false;
    tickGame(botEcho, { moveX: 0, moveY: 0, aimX: teammate.x, aimY: teammate.y });
    expect(deadBot.echoUsed).toBe(true);
    expect(botEcho.echoMarkers.some(marker => marker.ownerTeam === teammate.team)).toBe(true);

    const reload = activeMatch();
    const shooter = human(reload);
    shooter.ammo = 0;
    for (let tick = 0; tick < Math.ceil(BALANCE.heroes.KOR.reload * BALANCE.tickRate) + 2; tick++) {
      tickGame(reload, { moveX: 0, moveY: 0, aimX: shooter.x, aimY: shooter.y });
    }
    expect(shooter.ammo).toBe(BALANCE.heroes.KOR.magazine);
  });
});
