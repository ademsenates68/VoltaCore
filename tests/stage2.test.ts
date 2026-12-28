import { describe, expect, it } from 'vitest';
import { BALANCE, type Hero } from '../src/shared/balance';
import { SITE_CELLS } from '../src/shared/map';
import { applyDamage, confirmHeroSelection, createMatch, getCompositionWarnings, selectHero, tickGame, visibleAbilityEffects, visibleEffects, visibleEnemies } from '../src/shared/simulation';
import type { BotDifficulty, MatchState, PlayerInput, PlayerState } from '../src/shared/model';

const idle: PlayerInput = { moveX: 0, moveY: 0, aimX: 15.5, aimY: 10.5 };

function activeMatch(hero: Hero, difficulty: BotDifficulty = 'easy'): MatchState {
  const state = createMatch(hero, 2, difficulty);
  confirmHeroSelection(state);
  state.phase = 'active';
  state.roundTime = BALANCE.round.duration;
  return state;
}

function setHero(player: PlayerState, hero: Hero): void {
  player.hero = hero;
  player.hp = BALANCE.heroes[hero].hp;
  player.ammo = BALANCE.heroes[hero].magazine;
  player.reload = 0;
}

function duel(hero: Hero): { state: MatchState; owner: PlayerState; enemy: PlayerState } {
  const state = activeMatch(hero);
  const owner = state.players.find(player => player.human)!;
  const enemy = state.players.find(player => player.team !== owner.team)!;
  state.players.forEach(player => {
    player.alive = player === owner || player === enemy;
    player.reload = player === owner ? 0 : 60;
    player.fireCooldown = player === owner ? 0 : 60;
    player.skillCooldown = 60;
    player.skillCooldown2 = 60;
    player.ultimateCharge = 0;
  });
  owner.skillCooldown = 0;
  owner.skillCooldown2 = 0;
  owner.x = 10.5;
  owner.y = 9.5;
  enemy.x = 12.5;
  enemy.y = 9.5;
  enemy.hp = 100;
  enemy.rooted = 60;
  return { state, owner, enemy };
}

function tick(state: MatchState, input: PlayerInput = idle, count = 1): void {
  for (let index = 0; index < count; index++) tickGame(state, input);
}

describe('Stage 2 hero selection and abilities', () => {
  it('drafts unique heroes per team, allows cross-team mirrors, and auto-locks at 20 seconds', () => {
    const state = createMatch('KOR', 2);
    expect(state.phase).toBe('hero-select');
    expect(state.phaseTime).toBe(BALANCE.round.heroSelection);

    const human = state.players.find(player => player.human)!;
    const allies = state.players.filter(player => player.team === human.team);
    const bot = allies.find(player => !player.human)!;
    const previous = human.hero;
    const selected = bot.hero;
    expect(selectHero(state, selected)).toBe(true);
    expect(human.hero).toBe(selected);
    expect(bot.hero).toBe(previous);
    expect(new Set(allies.map(player => player.hero)).size).toBe(3);

    const opposite = state.players.find(player => player.team !== human.team)!;
    opposite.hero = human.hero;
    expect(state.players.filter(player => player.team === opposite.team).map(player => player.hero)).toContain(human.hero);
    expect(getCompositionWarnings(['KOR', 'SIS', 'UMAY'])).toEqual([]);
    expect(getCompositionWarnings(['KILIT', 'SIS', 'VEGA'])).toContain('support');

    tickGame(state, idle, BALANCE.round.heroSelection);
    expect(state.phase).toBe('preparation');
    expect(selectHero(state, 'ATMACA')).toBe(false);
  });

  it('implements ATMACA scan, shock, global reveal, and precision reveal', () => {
    const scan = duel('ATMACA');
    tick(scan.state, { ...idle, aimX: scan.enemy.x, aimY: scan.enemy.y, skill1: true });
    expect(scan.owner.skillCooldown).toBe(BALANCE.skills.atmacaScan.cooldown);
    expect(visibleAbilityEffects(scan.state, scan.owner.team).some(effect => effect.mode === 'reveal')).toBe(true);
    expect(visibleAbilityEffects(scan.state, scan.enemy.team).some(effect => effect.mode === 'reveal' && effect.warning > 0)).toBe(true);
    tick(scan.state, idle, 6);
    expect(scan.enemy.revealTeam).toBe(scan.owner.team);
    expect(visibleEnemies(scan.state, scan.owner.team)).toContain(scan.enemy);

    const shock = duel('ATMACA');
    tick(shock.state, { ...idle, aimX: shock.enemy.x, aimY: shock.enemy.y, skill2: true });
    expect(shock.owner.skillCooldown2).toBe(BALANCE.skills.atmacaShock.cooldown);
    expect(visibleAbilityEffects(shock.state, shock.enemy.team).some(effect => effect.mode === 'damage-stun' && effect.warning > 0)).toBe(true);
    tick(shock.state, idle, 6);
    expect(shock.enemy.hp).toBe(70);
    expect(shock.enemy.stunned).toBeGreaterThan(0.5);

    const ultimate = duel('ATMACA');
    ultimate.owner.ultimateCharge = BALANCE.ultimateCost.ATMACA;
    tick(ultimate.state, { ...idle, ultimate: true });
    expect(ultimate.owner.ultimateCharge).toBe(0);
    expect(ultimate.enemy.revealTeam).toBe(ultimate.owner.team);
    expect(ultimate.enemy.revealed).toBe(BALANCE.skills.atmacaUltimate.duration);

    const precision = duel('ATMACA');
    precision.owner.x = 10.5;
    precision.enemy.x = 13.5;
    precision.owner.ammo = 1;
    tick(precision.state, { ...idle, aimX: precision.enemy.x, aimY: precision.enemy.y, fire: true });
    expect(precision.enemy.lastHitPrecision).toBe(true);
    expect(precision.enemy.revealTeam).toBe(precision.owner.team);
    expect(precision.enemy.revealed).toBe(1);
  });

  it('implements DEMIR shield, charge, earthquake, and reduced slow/knockback', () => {
    const shield = duel('DEMIR');
    tick(shield.state, { ...idle, aimX: shield.enemy.x, aimY: shield.enemy.y, skill1: true });
    expect(shield.owner.shieldHp).toBe(BALANCE.skills.demirShield.hp);
    expect(shield.owner.shieldTime).toBeGreaterThan(2.9);
    const health = shield.owner.hp;
    applyDamage(shield.state, shield.owner, 20, shield.enemy);
    expect(shield.owner.hp).toBe(health);
    expect(shield.owner.shieldHp).toBe(480);

    const charge = duel('DEMIR');
    charge.enemy.hero = 'DEMIR';
    charge.enemy.x = 13;
    charge.enemy.hp = 100;
    const startX = charge.enemy.x;
    tick(charge.state, { ...idle, aimX: 13.5, aimY: 9.5, skill2: true });
    expect(charge.owner.skillCooldown2).toBe(BALANCE.skills.demirCharge.cooldown);
    expect(charge.enemy.hp).toBe(80);
    expect(charge.enemy.x).toBe(startX);

    const knockback = duel('DEMIR');
    knockback.enemy.hero = 'ATMACA';
    knockback.enemy.x = 13;
    tick(knockback.state, { ...idle, aimX: 13.5, aimY: 9.5, skill2: true });
    expect(knockback.enemy.x).toBeGreaterThan(13);

    const quake = duel('DEMIR');
    quake.owner.ultimateCharge = BALANCE.ultimateCost.DEMIR;
    tick(quake.state, { ...idle, ultimate: true });
    expect(visibleAbilityEffects(quake.state, quake.enemy.team).some(effect => effect.mode === 'damage-stun' && effect.warning > 0)).toBe(true);
    expect(quake.enemy.hp).toBe(100);
    tick(quake.state, idle, 20);
    expect(quake.enemy.hp).toBe(60);
    expect(quake.enemy.stunned).toBeGreaterThan(0.9);

    const slow = duel('SIS');
    slow.enemy.hero = 'DEMIR';
    slow.state.smokeFields.push({
      x: slow.enemy.x, y: slow.enemy.y, kind: 'toxic', radius: 2, duration: 4,
      ownerTeam: slow.owner.team, damageRemainder: 0,
    });
    tick(slow.state);
    expect(slow.enemy.slowMultiplier).toBeCloseTo(0.85);
  });

  it('implements UMAY staff healing/passive, healing circle, wind cleanse, and interrupted revive', () => {
    const staff = duel('UMAY');
    const ally = staff.state.players.find(player => player.team === staff.owner.team && player !== staff.owner)!;
    ally.alive = true;
    ally.x = 12.5;
    ally.y = 9.5;
    ally.hp = 50;
    staff.owner.hp = 60;
    staff.owner.ammo = 1;
    tick(staff.state, { ...idle, aimX: ally.x, aimY: ally.y, fire: true });
    expect(ally.hp).toBe(65);
    expect(staff.owner.hp).toBeCloseTo(64.5);

    const heal = duel('UMAY');
    const healAlly = heal.state.players.find(player => player.team === heal.owner.team && player !== heal.owner)!;
    healAlly.alive = true;
    healAlly.x = 11.5;
    healAlly.y = 9.5;
    healAlly.hp = 50;
    tick(heal.state, { ...idle, aimX: healAlly.x, aimY: healAlly.y, skill1: true });
    expect(heal.owner.skillCooldown).toBe(BALANCE.skills.umayHeal.cooldown);
    expect(visibleAbilityEffects(heal.state, heal.owner.team).some(effect => effect.mode === 'heal' && effect.warning > 0)).toBe(true);
    tick(heal.state, idle, 12);
    expect(healAlly.hp).toBeGreaterThan(50);

    const wind = duel('UMAY');
    const windAlly = wind.state.players.find(player => player.team === wind.owner.team && player !== wind.owner)!;
    windAlly.alive = true;
    windAlly.x = 11.5;
    windAlly.y = 9.5;
    windAlly.rooted = 1;
    windAlly.slowTime = 1;
    windAlly.slowMultiplier = 0.6;
    tick(wind.state, { ...idle, aimX: windAlly.x, aimY: windAlly.y, skill2: true });
    expect(windAlly.rooted).toBe(0);
    expect(windAlly.slowTime).toBe(0);
    expect(windAlly.speedMultiplier).toBe(BALANCE.skills.umayWind.speedMultiplier);
    expect(wind.owner.skillCooldown2).toBe(BALANCE.skills.umayWind.cooldown);

    const invalidWind = duel('UMAY');
    tick(invalidWind.state, {
      ...idle, aimX: invalidWind.enemy.x, aimY: invalidWind.enemy.y, skill2: true,
    });
    expect(invalidWind.owner.skillCooldown2).toBe(0);
    expect(invalidWind.enemy.speedTime).toBe(0);

    const revive = duel('UMAY');
    const body = revive.state.players.find(player => player.team === revive.owner.team && player !== revive.owner)!;
    body.alive = false;
    body.x = 11.2;
    body.y = 9.5;
    revive.owner.ultimateCharge = BALANCE.ultimateCost.UMAY;
    const cast = { ...idle, aimX: body.x, aimY: body.y, ultimate: true };
    tick(revive.state, cast, 20);
    expect(revive.owner.reviveProgress).toBeGreaterThan(0);
    expect(revive.owner.reviveTargetId).toBe(body.id);
    applyDamage(revive.state, revive.owner, 5, revive.enemy);
    tick(revive.state, cast);
    expect(revive.owner.reviveProgress).toBe(0);
    tick(revive.state, cast, 45);
    expect(body.alive).toBe(true);
    expect(body.hp).toBe(BALANCE.skills.umayRevive.health);
    expect(revive.owner.ultimateUsedThisRound).toBe(true);
    expect(revive.owner.ultimateCharge).toBe(0);
  });

  it('implements VEGA charge scaling, backstep, visible mines, and wall-piercing ray', () => {
    const charge = duel('VEGA');
    charge.owner.x = 14.5;
    charge.enemy.x = 16.5;
    charge.enemy.hp = 180;
    tick(charge.state, idle, 16);
    tick(charge.state, { ...idle, aimX: charge.enemy.x, aimY: charge.enemy.y, fire: true }, 24);
    expect(charge.owner.ammo).toBe(BALANCE.heroes.VEGA.magazine);
    expect(charge.owner.weaponCharge).toBeCloseTo(BALANCE.heroes.VEGA.chargeTime);
    tick(charge.state, { ...idle, aimX: charge.enemy.x, aimY: charge.enemy.y });
    expect(charge.enemy.hp).toBe(95);
    expect(charge.enemy.lastHitPrecision).toBe(true);

    const backstep = duel('VEGA');
    backstep.owner.x = 14.5;
    backstep.enemy.x = 16.5;
    tick(backstep.state, { ...idle, aimX: backstep.enemy.x, aimY: backstep.enemy.y, skill1: true });
    expect(backstep.owner.x).toBeCloseTo(11.5);
    expect(backstep.owner.skillCooldown).toBe(BALANCE.skills.vegaBackstep.cooldown);

    const mine = duel('VEGA');
    mine.enemy.x = 13;
    tick(mine.state, { ...idle, aimX: 14.5, aimY: 9.5, skill2: true });
    expect(mine.owner.skillCooldown2).toBe(BALANCE.skills.vegaMine.cooldown);
    expect(visibleEffects(mine.state, mine.enemy.team).some(field => field.kind === 'ice')).toBe(true);
    mine.enemy.x = 14;
    tick(mine.state);
    expect(mine.enemy.slowMultiplier).toBeCloseTo(0.6);
    expect(mine.state.smokeFields.some(field => field.kind === 'ice')).toBe(false);

    const ray = duel('VEGA');
    ray.owner.x = 12.5;
    ray.owner.y = 7.5;
    ray.enemy.x = 12.5;
    ray.enemy.y = 9.5;
    ray.owner.ultimateCharge = BALANCE.ultimateCost.VEGA;
    const rayCast = { ...idle, aimX: ray.enemy.x, aimY: ray.enemy.y, ultimate: true };
    tick(ray.state, rayCast);
    expect(visibleAbilityEffects(ray.state, ray.enemy.team).some(effect => effect.mode === 'ray')).toBe(true);
    tick(ray.state, idle, 31);
    expect(ray.enemy.alive).toBe(false);
  });

  it('implements BORA third-orb splash, lightning telegraph, vortex pull, and storm damage', () => {
    const orb = duel('BORA');
    const splash = orb.state.players.find(player => player.team !== orb.owner.team && player !== orb.enemy)!;
    splash.alive = true;
    splash.reload = 60;
    splash.rooted = 60;
    splash.fireCooldown = 60;
    splash.x = 12.5;
    splash.y = 10.8;
    orb.enemy.x = 12.5;
    orb.enemy.y = 9.5;
    orb.enemy.hp = 180;
    splash.hp = 100;
    for (let shot = 0; shot < 3; shot++) {
      orb.owner.fireCooldown = 0;
      tick(orb.state, { ...idle, aimX: orb.enemy.x, aimY: orb.enemy.y, fire: true });
    }
    expect(orb.enemy.hp).toBe(63);
    expect(splash.hp).toBe(70);

    const lightning = duel('BORA');
    tick(lightning.state, { ...idle, aimX: lightning.enemy.x, aimY: lightning.enemy.y, skill1: true });
    expect(lightning.owner.skillCooldown).toBe(BALANCE.skills.boraLightning.cooldown);
    expect(visibleAbilityEffects(lightning.state, lightning.enemy.team).some(effect => effect.mode === 'damage-stun' && effect.warning > 0)).toBe(true);
    expect(lightning.enemy.hp).toBe(100);
    tick(lightning.state, idle, 12);
    expect(lightning.enemy.hp).toBe(55);

    const vortex = duel('BORA');
    const startX = vortex.enemy.x;
    tick(vortex.state, { ...idle, aimX: 13.5, aimY: 9.5, skill2: true });
    expect(vortex.owner.skillCooldown2).toBe(BALANCE.skills.boraVortex.cooldown);
    expect(visibleAbilityEffects(vortex.state, vortex.enemy.team).some(effect => effect.mode === 'vortex' && effect.warning > 0)).toBe(true);
    tick(vortex.state, idle, 15);
    expect(vortex.enemy.x).toBeGreaterThan(startX);

    const storm = duel('BORA');
    storm.owner.ultimateCharge = BALANCE.ultimateCost.BORA;
    tick(storm.state, { ...idle, aimX: storm.enemy.x, aimY: storm.enemy.y, ultimate: true });
    expect(storm.owner.ultimateCharge).toBe(0);
    expect(storm.enemy.hp).toBe(100);
    expect(visibleAbilityEffects(storm.state, storm.enemy.team).some(effect => effect.mode === 'storm' && effect.warning > 0)).toBe(true);
    tick(storm.state, idle, 35);
    expect(storm.enemy.hp).toBeLessThan(100);
  });

  it('rejects cancelled and out-of-range casts without consuming charges or cooldowns', () => {
    const cancelled = duel('ATMACA');
    cancelled.owner.smokeCharges = 2;
    tick(cancelled.state, {
      ...idle, aimX: cancelled.enemy.x, aimY: cancelled.enemy.y, skill1: true, skillCancel: true,
    });
    expect(cancelled.owner.skillCooldown).toBe(0);
    expect(cancelled.state.abilityEffects).toHaveLength(0);

    const outOfRange = duel('ATMACA');
    tick(outOfRange.state, { ...idle, aimX: outOfRange.owner.x + 11, aimY: outOfRange.owner.y, skill2: true });
    expect(outOfRange.owner.skillCooldown2).toBe(0);
    expect(outOfRange.state.abilityEffects).toHaveLength(0);

    const invalidUlt = duel('SIS');
    invalidUlt.owner.ultimateCharge = BALANCE.ultimateCost.SIS;
    tick(invalidUlt.state, {
      ...idle, aimX: invalidUlt.owner.x + BALANCE.skills.sisBlackout.range + 1,
      aimY: invalidUlt.owner.y, ultimate: true,
    });
    expect(invalidUlt.owner.ultimateCharge).toBe(BALANCE.ultimateCost.SIS);
  });

  it('cancels every new hero cast without consuming a charge or starting cooldown', () => {
    for (const hero of ['ATMACA', 'DEMIR', 'UMAY', 'VEGA', 'BORA'] as const) {
      for (const ability of ['skill1', 'skill2', 'ultimate'] as const) {
        const { state, owner, enemy } = duel(hero);
        owner.ultimateCharge = BALANCE.ultimateCost[hero];
        tick(state, {
          ...idle, aimX: enemy.x, aimY: enemy.y, skillCancel: true,
          [ability]: true,
        });
        expect(owner.skillCooldown).toBe(0);
        expect(owner.skillCooldown2).toBe(0);
        expect(owner.ultimateCharge).toBe(BALANCE.ultimateCost[hero]);
        expect(state.abilityEffects).toHaveLength(0);
      }
    }
  });

  it('has role-aware bot skill use, difficulty pacing, and objective retakes', () => {
    for (const hero of ['ATMACA', 'DEMIR', 'UMAY', 'VEGA', 'BORA'] as const) {
      const state = activeMatch('KOR', 'hard');
      const human = state.players.find(player => player.human)!;
      const bot = state.players.find(player => !player.human && player.team === human.team)!;
      const enemy = state.players.find(player => player.team !== human.team)!;
      state.players.forEach(player => { player.alive = player === human || player === bot || player === enemy; });
      setHero(bot, hero);
      bot.reload = 0;
      bot.skillCooldown = 0;
      bot.skillCooldown2 = 0;
      bot.fireCooldown = 60;
      bot.x = 14.5;
      bot.y = 9.5;
      enemy.x = 16.5;
      enemy.y = 9.5;
      enemy.rooted = 60;
      enemy.reload = 60;
      human.hp = 50;
      human.x = 15.5;
      human.y = 9.5;
      tickGame(state, idle);
      const usedSkill = hero === 'DEMIR' ? bot.shieldTime > 0
        : state.abilityEffects.some(effect => effect.ownerId === bot.id) ||
          state.smokeFields.some(field => field.ownerId === bot.id);
      expect(usedSkill, `${hero} bot should use a real skill`).toBe(true);
    }

    const easy = activeMatch('KOR', 'easy');
    const hard = activeMatch('KOR', 'hard');
    for (const state of [easy, hard]) {
      const player = state.players.find(actor => actor.human)!;
      const bot = state.players.find(actor => !actor.human && actor.team === player.team)!;
      const enemy = state.players.find(actor => actor.team !== player.team)!;
      state.players.forEach(actor => { actor.alive = actor === player || actor === bot || actor === enemy; });
      setHero(bot, 'ATMACA');
      bot.reload = 0;
      bot.skillCooldown = 0;
      bot.x = 10.5;
      bot.y = 9.5;
      enemy.x = 12.5;
      enemy.y = 9.5;
      enemy.rooted = 60;
      enemy.reload = 60;
      state.roundTime = BALANCE.round.duration - 5 / BALANCE.tickRate;
    }
    tickGame(easy, idle);
    tickGame(hard, idle);
    expect(easy.abilityEffects).toHaveLength(0);
    expect(hard.abilityEffects.some(effect => effect.mode === 'reveal')).toBe(true);

    const retake = activeMatch('KOR', 'normal');
    const human = retake.players.find(player => player.human)!;
    const defender = retake.players.find(player => !player.human && player.team !== human.team)!;
    retake.attackers = human.team;
    retake.core = { status: 'planted', x: 15.5, y: 10.5, fuse: 20, defuseProgress: 0 };
    retake.players.forEach(player => { player.alive = player === human || player === defender; });
    defender.x = 15.5;
    defender.y = 12.5;
    defender.reload = 0;
    const previousDistance = Math.hypot(defender.x - retake.core.x, defender.y - retake.core.y);
    tickGame(retake, idle);
    expect(Math.hypot(defender.x - retake.core.x, defender.y - retake.core.y)).toBeLessThan(previousDistance);

    const plant = activeMatch('KOR', 'normal');
    const carrier = plant.players.find(player => !player.human && player.team === plant.attackers)!;
    const distantDefender = plant.players.find(player => player.team !== carrier.team)!;
    plant.players.forEach(player => { player.alive = player === carrier || player === distantDefender; });
    distantDefender.x = 15.5;
    distantDefender.y = 10.5;
    distantDefender.stunned = BALANCE.round.plant * BALANCE.tickRate;
    const site = SITE_CELLS.A[0]!;
    carrier.x = site.x;
    carrier.y = site.y;
    carrier.reload = 0;
    plant.core = { status: 'carried', carrierId: carrier.id, x: site.x, y: site.y, fuse: 0, defuseProgress: 0 };
    tick(plant);
    expect(carrier.plantProgress).toBeGreaterThan(0);
    tick(plant, idle, BALANCE.round.plant * BALANCE.tickRate - 1);
    expect(plant.core.status).toBe('planted');
  });
});
