import { BALANCE, type Hero } from './balance';
import { cellAt, closestSite, distance, isWalkable, lineOfSight, mapFor, pathStep, type MapId, type Point, siteCells, spawnCells } from './map';
import type { AbilityEffect, BotDifficulty, EchoMarker, MatchState, PlayerInput, PlayerState, Team } from './model';

const HEROES = Object.keys(BALANCE.heroes) as Hero[];
const otherTeam = (team: Team): Team => team === 'sun' ? 'moon' : 'sun';
const isAttack = (state: MatchState, team: Team): boolean => state.attackers === team;

function makePlayer(id: string, team: Team, hero: Hero, human: boolean, x: number, y: number): PlayerState {
  const stats = BALANCE.heroes[hero];
  return {
    id, team, hero, human, isBot: !human, x, y, hp: stats.hp, alive: true, ammo: stats.magazine,
    reload: 0, fireCooldown: 0, shotFlash: 0, shotAngle: 0, lastDamage: 0, lastHitPrecision: false, hitConfirm: 0,
    hitConfirmPrecision: false,
    plantProgress: 0, defuseProgress: 0,
    echoUsed: false, shotReveal: 0, skillCooldown: 0, skillCooldown2: 0, damageFlash: 0,
    blind: 0, rooted: 0, stunned: 0, slowTime: 0, slowMultiplier: 1, speedTime: 0, speedMultiplier: 1,
    shieldHp: 0, shieldTime: 0, shieldAngle: 0, weaponCharge: 0, stationaryTime: 0, shotsFired: 0,
    matchDamageDealt: 0, matchEliminations: 0, skillCasts: 0, precisionHits: 0,
    matchObjectiveActions: 0, matchEchoReveals: 0, matchHealing: 0,
    iceTrapsPlaced: 0, ultimateUsedThisRound: false, reviveProgress: 0, reviveInterrupted: false,
    ultimateCharge: BALANCE.ultimate.startingCharge, ultimateTime: 0, trapsPlaced: 0,
    smokeCharges: hero === 'SIS' ? 2 : 0, smokeRecharge: 0, revealed: 0,
    name: human ? 'OYUNCU' : `${hero} BOT`,
  };
}

function teamRoster(hero: Hero | undefined, seed: number): Hero[] {
  const compositions: Hero[][] = Object.values(BALANCE.compositions).map(composition => [...composition]);
  const base = hero
    ? compositions.find(composition => composition.includes(hero)) ?? compositions[0]!
    : compositions[Math.abs(seed) % compositions.length]!;
  const picked = hero ? [hero, ...base.filter(item => item !== hero)] : [...base];
  for (const candidate of [...HEROES].sort((a, b) => {
    const left = (seed + HEROES.indexOf(a) * 17) % HEROES.length;
    const right = (seed + HEROES.indexOf(b) * 17) % HEROES.length;
    return left - right;
  })) {
    if (picked.length >= 3) break;
    if (!picked.includes(candidate)) picked.push(candidate);
  }
  return picked.slice(0, 3);
}

export function getCompositionWarnings(heroes: readonly Hero[]): string[] {
  const roles = new Set(heroes.map(hero => BALANCE.heroes[hero].role));
  const warnings: string[] = [];
  if (!roles.has('support')) warnings.push('support');
  if (!roles.has('scout') && !roles.has('control')) warnings.push('vision');
  if (!roles.has('tank') && !roles.has('sentinel') && !roles.has('entry')) warnings.push('frontline');
  return warnings;
}

export function configurePlayerHero(player: PlayerState, hero: Hero): void {
  const stats = BALANCE.heroes[hero];
  player.hero = hero;
  if (player.isBot) player.name = `${hero} BOT`;
  player.hp = stats.hp;
  player.ammo = stats.magazine;
  player.reload = 0;
  player.smokeCharges = hero === 'SIS' ? 2 : 0;
  player.smokeRecharge = 0;
}

export function visibleEffects(state: MatchState, team: Team): MatchState['smokeFields'] {
  return state.smokeFields.filter(field => {
    if (field.ownerTeam === team) return true;
    if (field.kind === 'ice') {
      return state.players.some(viewer => viewer.alive && viewer.team === team &&
        distance(viewer, field) <= BALANCE.skills.vegaMine.revealRange);
    }
    return field.kind !== 'trap' && tileVisible(state, team, field, field);
  });
}

export function visibleAbilityEffects(state: MatchState, team: Team): AbilityEffect[] {
  return state.abilityEffects.flatMap(effect => {
    if (effect.ownerTeam === team) return [effect];
    if (effect.endX === undefined || effect.endY === undefined) {
      return tileVisible(state, team, effect, undefined) ? [effect] : [];
    }
    const end = { x: effect.endX, y: effect.endY };
    const distanceToEnd = distance(effect, end);
    const steps = Math.ceil(distanceToEnd / 0.2);
    let runStart: Point | undefined;
    let runEnd: Point | undefined;
    let bestRun: { start: Point; end: Point; length: number } | undefined;
    const finishRun = (): void => {
      if (!runStart || !runEnd) return;
      const length = distance(runStart, runEnd);
      if (!bestRun || length > bestRun.length) bestRun = { start: runStart, end: runEnd, length };
      runStart = undefined;
      runEnd = undefined;
    };
    for (let index = 1; index <= steps; index++) {
      const ratio = index / steps;
      const point = {
        x: effect.x + (end.x - effect.x) * ratio,
        y: effect.y + (end.y - effect.y) * ratio,
      };
      if (tileVisible(state, team, point, undefined)) {
        runStart ??= point;
        runEnd = point;
      } else finishRun();
    }
    finishRun();
    if (!bestRun) return [];
    return bestRun.length > 0.05
      ? [{ ...effect, x: bestRun.start.x, y: bestRun.start.y, endX: bestRun.end.x, endY: bestRun.end.y }]
      : [{ ...effect, x: bestRun.start.x, y: bestRun.start.y, endX: undefined, endY: undefined }];
  });
}

function spawnFor(isAttacker: boolean, index: number, mapId: MapId = 'market'): Point {
  const cells = spawnCells(mapId);
  const list = isAttacker ? cells.attackers : cells.defenders;
  const center = list[Math.floor(list.length / 2)]!;
  const shift = index - 1;
  return { x: center.x + shift, y: center.y };
}

export function createMatch(
  hero: Hero = 'KOR',
  seed = Date.now(),
  botDifficulty: BotDifficulty = 'easy',
  mapId: MapId = 'market',
): MatchState {
  const attackers: Team = seed % 2 === 0 ? 'sun' : 'moon';
  const players: PlayerState[] = [];
  const rosters = { sun: teamRoster(hero, seed), moon: teamRoster(undefined, seed + 1) };
  for (const team of ['sun', 'moon'] as const) {
    for (let index = 0; index < 3; index++) {
      const selected = rosters[team][index]!;
      const spawn = spawnFor(team === attackers, index, mapId);
      players.push(makePlayer(`${team}-${index}`, team, selected, team === 'sun' && index === 0, spawn.x, spawn.y));
    }
  }
  const carrier = players.find(player => player.team === attackers)!;
  return {
    players, mapId, phase: 'hero-select', botDifficulty, round: 1, score: { sun: 0, moon: 0 }, attackers, startingAttackers: attackers,
    roundTime: BALANCE.round.duration, phaseTime: BALANCE.round.heroSelection,
    core: { status: 'carried', carrierId: carrier.id, x: carrier.x, y: carrier.y, fuse: 0, defuseProgress: 0 },
    echoMarkers: [], smokeFields: [], abilityEffects: [], notices: [],
  };
}

export function createPracticeMatch(
  hero: Hero = 'KOR',
  mapId: MapId = 'market',
  mode: 'tutorial' | 'range' = 'range',
): MatchState {
  const state = createMatch(hero, 2, 'easy', mapId);
  const human = state.players.find(player => player.human)!;
  state.attackers = human.team;
  state.startingAttackers = human.team;
  state.phase = 'active';
  state.phaseTime = BALANCE.tutorial.durationSeconds;
  state.roundTime = BALANCE.tutorial.durationSeconds;
  state.trainingMode = mode;
  const spawn = spawnFor(true, 1, mapId);
  human.x = spawn.x;
  human.y = spawn.y;
  const carrier = human;
  state.core = { status: 'carried', carrierId: carrier.id, x: carrier.x, y: carrier.y, fuse: 0, defuseProgress: 0 };
  const map = mapFor(mapId);
  const targetPoints = map.flatMap((row, y) => [...row].flatMap((cell, x) => {
    const point = { x: x + 0.5, y: y + 0.5 };
    return cell !== '#' && distance(point, human) >= 3 && distance(point, human) <= 7
      ? [point] : [];
  })).filter(point => lineOfSight(human, point, mapId))
    .sort((a, b) => distance(human, a) - distance(human, b));
  const practiceSpawns: Point[] = [];
  for (const point of targetPoints) {
    if (practiceSpawns.every(existing => distance(existing, point) >= 2.2)) practiceSpawns.push(point);
    if (practiceSpawns.length === 3) break;
  }
  const enemies = state.players.filter(player => player.team !== human.team);
  enemies.forEach((target, index) => {
    const targetPoint = practiceSpawns[index] ?? targetPoints[0];
    target.x = targetPoint?.x ?? human.x + (index + 2);
    target.y = targetPoint?.y ?? human.y - 5;
    target.hp = BALANCE.heroes[target.hero].hp;
    target.name = `${target.hero} PRACTICE BOT`;
  });
  return state;
}

export function selectHero(state: MatchState, hero: Hero): boolean {
  const human = state.players.find(player => player.human);
  return human ? selectHeroForPlayer(state, human.id, hero) : false;
}

export function selectHeroForPlayer(state: MatchState, playerId: string, hero: Hero): boolean {
  if (state.phase !== 'hero-select') return false;
  const picker = state.players.find(player => player.id === playerId && !player.isBot);
  if (!picker) return false;
  const conflict = state.players.find(player => player.id !== picker.id && player.team === picker.team && player.hero === hero);
  if (hero === picker.hero) return true;
  if (conflict && !conflict.isBot) return false;
  const previousHero = picker.hero;
  configurePlayerHero(picker, hero);
  if (conflict) configurePlayerHero(conflict, previousHero);
  return true;
}

export function confirmHeroSelection(state: MatchState): boolean {
  if (state.phase !== 'hero-select') return false;
  state.phase = 'preparation';
  state.phaseTime = BALANCE.round.preparation;
  return true;
}

function withinSite(point: Point, mapId: MapId = 'market'): boolean {
  const sites = siteCells(mapId);
  return [...sites.A, ...sites.B].some(site => distance(point, site) <= BALANCE.core.interactionRange);
}

function canSee(state: MatchState, viewer: PlayerState, target: PlayerState): boolean {
  if (!viewer.alive || !target.alive || viewer.team === target.team) return false;
  if (target.revealTeam === viewer.team && target.revealed > 0) return true;
  if (state.echoMarkers.some(marker => marker.ownerTeam === viewer.team && marker.reveal > 0 &&
    distance(target, marker) <= BALANCE.echo.radius)) return true;
  if (state.smokeFields.some(field => field.kind === 'trap' && field.ownerTeam === viewer.team &&
    distance(target, field) <= BALANCE.skills.kilitTrap.detectionRange)) return true;
  if (state.smokeFields.some(field => field.kind === 'ice' && field.ownerTeam === viewer.team &&
    distance(target, field) <= BALANCE.skills.vegaMine.revealRange)) return true;
  const range = distance(viewer, target);
  const ownSmoke = state.smokeFields.some(smoke => smoke.kind === 'smoke' && smoke.ownerTeam === viewer.team && distance(viewer, smoke) <= smoke.radius);
  const enemySmoke = state.smokeFields.some(smoke => smoke.kind === 'smoke' && distance(target, smoke) <= smoke.radius);
  if (enemySmoke && !(viewer.hero === 'SIS' && ownSmoke && range <= BALANCE.skills.sisSmoke.silhouetteRange)) return false;
  const blackedOut = state.smokeFields.some(field => field.kind === 'blackout' && field.ownerTeam !== viewer.team && distance(viewer, field) <= field.radius);
  if (range > (viewer.blind > 0 ? BALANCE.player.blindedVision :
    blackedOut ? BALANCE.skills.sisBlackout.vision :
      ownSmoke && viewer.hero === 'SIS' ? BALANCE.skills.sisSmoke.silhouetteRange : BALANCE.player.vision)) return false;
  if (!hasLineOfSight(state, viewer, target, viewer)) return false;
  if (cellAt(target.x, target.y, state.mapId) === 'b' && range > BALANCE.player.bushRevealRadius && target.shotReveal <= 0) return false;
  return true;
}

export function visibleEnemies(state: MatchState, team: Team): PlayerState[] {
  return state.players.filter(target => state.players.some(viewer => viewer.team === team && canSee(state, viewer, target)));
}

export function tileVisible(state: MatchState, team: Team, point: Point, ignoreSmoke?: MatchState['smokeFields'][number]): boolean {
  return state.players.some(viewer => {
    if (!viewer.alive || viewer.team !== team) return false;
    const ownSmoke = state.smokeFields.some(field => field.kind === 'smoke' && field.ownerTeam === team && distance(viewer, field) <= field.radius);
    const blackedOut = state.smokeFields.some(field => field.kind === 'blackout' && field.ownerTeam !== team && distance(viewer, field) <= field.radius);
    const range = viewer.blind > 0 ? BALANCE.player.blindedVision :
      blackedOut ? BALANCE.skills.sisBlackout.vision :
        ownSmoke && viewer.hero === 'SIS' ? BALANCE.skills.sisSmoke.silhouetteRange : BALANCE.player.vision;
    return distance(viewer, point) <= range && hasLineOfSight(state, viewer, point, viewer, ignoreSmoke);
  });
}

function pointToSegment(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length));
  return distance(point, { x: start.x + t * dx, y: start.y + t * dy });
}

function wallAt(state: MatchState, point: Point): boolean {
  return state.smokeFields.some(field => field.kind === 'wall' && field.endX !== undefined && field.endY !== undefined &&
    pointToSegment(point, field, { x: field.endX, y: field.endY }) < BALANCE.player.radius);
}

function hasLineOfSight(
  state: MatchState,
  from: Point,
  to: Point,
  viewer?: PlayerState,
  ignoreSmoke?: MatchState['smokeFields'][number],
): boolean {
  const steps = Math.ceil(distance(from, to) / BALANCE.player.lineOfSightStep);
  for (let index = 1; index < steps; index++) {
    const ratio = index / steps;
    const point = { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
    if (cellAt(point.x, point.y, state.mapId) === '#' || wallAt(state, point)) return false;
  }
  const sisSmokeVision = viewer?.hero === 'SIS' && distance(viewer, to) <= BALANCE.skills.sisSmoke.silhouetteRange;
  return !state.smokeFields.some(field => field !== ignoreSmoke && field.kind === 'smoke' &&
    pointToSegment(field, from, to) <= field.radius &&
    !(sisSmokeVision && field.ownerTeam === viewer?.team && viewer !== undefined &&
      distance(viewer, field) <= field.radius));
}

function walkableCircle(state: MatchState, x: number, y: number): boolean {
  const r = BALANCE.player.radius;
  const corners = [{ x: x - r, y: y - r }, { x: x + r, y: y - r }, { x: x - r, y: y + r }, { x: x + r, y: y + r }];
  return corners.every(point => isWalkable(point.x, point.y, state.mapId) && !wallAt(state, point));
}

function movePlayer(state: MatchState, player: PlayerState, moveX: number, moveY: number, delta: number): void {
  if (player.rooted > 0 || player.stunned > 0) return;
  const length = Math.hypot(moveX, moveY);
  if (!length) return;
  const stats = BALANCE.heroes[player.hero];
  const scale = Math.min(1, length);
  const speed = stats.speed * (player.ultimateTime > 0 ? BALANCE.skills.korUltimate.moveMultiplier : 1) *
    (player.speedTime > 0 ? player.speedMultiplier : 1) *
    (player.hero === 'VEGA' && player.weaponCharge > 0 ? 0.7 : 1) *
    (player.slowTime > 0 ? player.slowMultiplier : 1);
  const dx = moveX / Math.max(1, length) * speed * scale * delta;
  const dy = moveY / Math.max(1, length) * speed * scale * delta;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / BALANCE.player.collisionStep));
  for (let i = 0; i < steps; i++) {
    const nx = player.x + dx / steps;
    if (walkableCircle(state, nx, player.y)) player.x = nx;
    const ny = player.y + dy / steps;
    if (walkableCircle(state, player.x, ny)) player.y = ny;
  }
}

export function predictPlayerMovement(
  state: MatchState,
  playerId: string,
  input: PlayerInput,
  delta = 1 / BALANCE.tickRate,
): Point | undefined {
  const player = state.players.find(actor => actor.id === playerId);
  if (!player || !player.alive) return undefined;
  const predicted = { ...player };
  movePlayer(state, predicted, input.moveX, input.moveY, delta);
  return { x: predicted.x, y: predicted.y };
}

function hitTarget(
  state: MatchState,
  shooter: PlayerState,
  aim: Point,
  damageOverride?: number,
  blastRadius = 0,
  historicalPositions?: ReadonlyMap<string, Point>,
): void {
  const stats = BALANCE.heroes[shooter.hero];
  const dx = aim.x - shooter.x;
  const dy = aim.y - shooter.y;
  const length = Math.hypot(dx, dy);
  if (!length) return;
  const end = { x: shooter.x + dx / length * stats.range, y: shooter.y + dy / length * stats.range };
  const targets = state.players
    .map(target => ({ target, position: historicalPositions?.get(target.id) ?? target }))
    .filter(({ target, position }) => target.alive && target.team !== shooter.team &&
      distance(shooter, position) <= stats.range && hasLineOfSight(state, shooter, position, shooter))
    .map(target => {
      const t = Math.max(0, Math.min(1, ((target.position.x - shooter.x) * (end.x - shooter.x) + (target.position.y - shooter.y) * (end.y - shooter.y)) /
        (stats.range * stats.range)));
      const nearest = { x: shooter.x + (end.x - shooter.x) * t, y: shooter.y + (end.y - shooter.y) * t };
      return { ...target, t, miss: distance(nearest, target.position) };
    })
    .filter(hit => hit.miss <= BALANCE.player.radius && hit.t < 1 && hasLineOfSight(state, shooter, hit.position, shooter))
    .sort((a, b) => a.t - b.t);
  const hit = targets[0];
  const turrets = visibleEffects(state, shooter.team)
    .filter(field => field.kind === 'turret' && field.ownerTeam !== shooter.team && field.hp !== undefined)
    .map(field => {
      const t = Math.max(0, Math.min(1, ((field.x - shooter.x) * (end.x - shooter.x) + (field.y - shooter.y) * (end.y - shooter.y)) /
        (stats.range * stats.range)));
      const nearest = { x: shooter.x + (end.x - shooter.x) * t, y: shooter.y + (end.y - shooter.y) * t };
      return { field, t, miss: distance(nearest, field) };
    })
    .filter(candidate => candidate.miss <= candidate.field.radius && candidate.t < 1 && hasLineOfSight(state, shooter, candidate.field, shooter))
    .sort((a, b) => a.t - b.t)[0];
  if (turrets && (!hit || turrets.t < hit.t)) {
    turrets.field.hp = Math.max(0, turrets.field.hp! - stats.damage);
    if (turrets.field.hp === 0) state.smokeFields = state.smokeFields.filter(field => field !== turrets.field);
    return;
  }
  if (!hit) return;
  const precision = hit.miss <= BALANCE.player.precisionRadius;
  const baseDamage = damageOverride ?? stats.damage;
  const damage = Math.ceil(baseDamage * (precision ? BALANCE.player.precisionMultiplier : 1));
  applyDamage(state, hit.target, damage, shooter, precision);
  if (precision && shooter.hero === 'ATMACA') {
    hit.target.revealTeam = shooter.team;
    hit.target.revealed = Math.max(hit.target.revealed, 1);
  }
  if (blastRadius > 0) {
    for (const target of state.players) {
      const position = historicalPositions?.get(target.id) ?? target;
      if (target !== hit.target && target.alive && target.team !== shooter.team &&
        distance(position, hit.position) <= blastRadius && hasLineOfSight(state, hit.position, position)) {
        applyDamage(state, target, baseDamage, shooter);
      }
    }
  }
}

export function applyDamage(state: MatchState, target: PlayerState, damage: number, source?: PlayerState, precision = false): void {
  if (!target.alive || damage <= 0) return;
  let remainingDamage = damage;
  if (target.shieldTime > 0 && target.shieldHp > 0) {
    const incomingAngle = source ? Math.atan2(source.y - target.y, source.x - target.x) : target.shieldAngle;
    let angleDifference = Math.abs(incomingAngle - target.shieldAngle);
    angleDifference = Math.min(angleDifference, Math.PI * 2 - angleDifference);
    if (!source || angleDifference <= Math.PI / 2) {
      const absorbed = Math.min(target.shieldHp, remainingDamage);
      target.shieldHp -= absorbed;
      remainingDamage -= absorbed;
    }
  }
  const appliedDamage = Math.min(target.hp, remainingDamage);
  target.hp = state.trainingMode && target.isBot
    ? Math.max(1, target.hp - remainingDamage)
    : Math.max(0, target.hp - remainingDamage);
  if (source && appliedDamage > 0) source.matchDamageDealt += appliedDamage;
  if (source && precision && appliedDamage > 0) source.precisionHits = (source.precisionHits ?? 0) + 1;
  target.lastDamage = remainingDamage;
  target.lastHitPrecision = precision;
  if (remainingDamage > 0) {
    target.damageFlash = BALANCE.feedback.damageFlashDuration;
    target.reviveProgress = 0;
    target.reviveTargetId = undefined;
    target.reviveInterrupted = true;
  }
  if (source) {
    source.hitConfirm = BALANCE.feedback.hitConfirmDuration;
    source.hitConfirmPrecision = precision;
  }
  if (target.hp > 0) return;
  target.alive = false;
  if (source) source.matchEliminations++;
  target.plantProgress = 0;
  target.defuseProgress = 0;
  target.ultimateCharge = Math.min(BALANCE.ultimateCost[target.hero], target.ultimateCharge + BALANCE.ultimate.deathCharge);
  if (source) {
    source.ultimateCharge = Math.min(BALANCE.ultimateCost[source.hero], source.ultimateCharge + BALANCE.ultimate.killCharge);
    if (source.hero === 'KOR' && source.ultimateTime > 0) {
      source.hp = Math.min(BALANCE.heroes.KOR.hp, source.hp + BALANCE.skills.korUltimate.killHeal);
    }
    if (source.hero === 'KOR') {
      source.ammo = BALANCE.heroes.KOR.magazine;
      source.reload = 0;
    }
  }
  state.notices.unshift(`${source?.hero ?? 'CORE'}  ›  ${target.hero}`);
  state.notices = state.notices.slice(0, 4);
  if (state.core.status === 'carried' && state.core.carrierId === target.id) {
    state.core = { status: 'dropped', x: target.x, y: target.y, fuse: 0, defuseProgress: 0 };
  }
}

function botInput(state: MatchState, player: PlayerState): PlayerInput {
  const visible = visibleEnemies(state, player.team);
  const target = visible.sort((a, b) => distance(player, a) - distance(player, b))[0];
  const difficulty = BALANCE.bot.difficulty[state.botDifficulty];
  const decisionTick = Math.floor((BALANCE.round.duration - state.roundTime) * BALANCE.tickRate);
  const mayUseSkill = decisionTick % difficulty.skillCadence === 0;
  const allyToHeal = state.players
    .filter(ally => ally.alive && ally.team === player.team && ally.id !== player.id &&
      ally.hp < BALANCE.heroes[ally.hero].hp * 0.75 && distance(player, ally) <= BALANCE.heroes[player.hero].range)
    .sort((a, b) => a.hp / BALANCE.heroes[a.hero].hp - b.hp / BALANCE.heroes[b.hero].hp)[0];
  const downAlly = state.players
    .filter(ally => !ally.alive && ally.team === player.team && distance(player, ally) <= BALANCE.skills.umayRevive.range)
    .sort((a, b) => distance(player, a) - distance(player, b))[0];
  const carrierReadyToPlant = state.core.status === 'carried' && state.core.carrierId === player.id &&
    isAttack(state, player.team) && withinSite(player, state.mapId);
  let goal: Point;
  if (target && distance(player, target) < BALANCE.bot.engageRange) goal = target;
  else if ((state.core.status === 'planted' && !isAttack(state, player.team)) ||
    (state.core.status === 'dropped' && isAttack(state, player.team))) goal = { x: state.core.x, y: state.core.y };
  else if (carrierReadyToPlant) goal = player;
  else goal = closestSite(player);
  let direct = distance(player, goal);
  let moveX = 0;
  let moveY = 0;
  if (target && player.hp / BALANCE.heroes[player.hero].hp < difficulty.retreatHealth &&
    distance(player, target) < BALANCE.bot.engageRange) {
    const awayX = player.x - target.x;
    const awayY = player.y - target.y;
    const awayLength = Math.hypot(awayX, awayY) || 1;
    moveX = awayX / awayLength;
    moveY = awayY / awayLength;
    direct = 0;
  }
  if (!carrierReadyToPlant && direct > BALANCE.bot.arriveRange) {
    const step = pathStep(player, goal, (x, y) => isWalkable(x, y, state.mapId) && !wallAt(state, { x, y }));
    const stepLength = Math.hypot(step.x, step.y) || 1;
    moveX = step.x / stepLength;
    moveY = step.y / stepLength;
    if (!walkableCircle(state, player.x + moveX * BALANCE.bot.avoidanceProbe, player.y + moveY * BALANCE.bot.avoidanceProbe)) {
      const candidates = [{ x: moveX, y: 0 }, { x: 0, y: moveY }, { x: -moveY, y: moveX }, { x: moveY, y: -moveX }];
      const next = candidates.find(step => walkableCircle(state, player.x + step.x * BALANCE.bot.avoidanceProbe, player.y + step.y * BALANCE.bot.avoidanceProbe)) ?? { x: 0, y: 0 };
      moveX = next.x;
      moveY = next.y;
    }
  }
  const aim = target
    ? {
      x: target.x + Math.sin(state.roundTime * BALANCE.bot.aimXFrequency + player.id.length) * difficulty.aimWobble,
      y: target.y + Math.cos(state.roundTime * BALANCE.bot.aimYFrequency + player.id.length) * difficulty.aimWobble,
    }
    : player.hero === 'UMAY' && allyToHeal ? allyToHeal : goal;
  const skillAim = player.hero === 'UMAY' && allyToHeal ? allyToHeal : target ?? goal;
  const skill1Ready = mayUseSkill && player.skillCooldown === 0 && player.reload === 0;
  const skill2Ready = mayUseSkill && player.skillCooldown2 === 0 && player.reload === 0;
  const ultimateReady = mayUseSkill && player.ultimateCharge >= BALANCE.ultimateCost[player.hero] && player.reload === 0;
  const skill1 = skill1Ready && (
    player.hero === 'KOR' && !!target && distance(player, target) > BALANCE.bot.korDashMinRange ||
    player.hero === 'SIS' && player.smokeCharges > 0 && !!target ||
    player.hero === 'KILIT' && player.trapsPlaced < BALANCE.skills.kilitTrap.limit && !!target ||
    player.hero === 'ATMACA' && !!target && distance(player, target) <= BALANCE.skills.atmacaScan.range ||
    player.hero === 'DEMIR' && !!target ||
    player.hero === 'UMAY' && !!allyToHeal ||
    player.hero === 'VEGA' && !!target && distance(player, target) < BALANCE.skills.vegaBackstep.distance + 1 ||
    player.hero === 'BORA' && !!target
  );
  const skill2 = skill2Ready && (
    player.hero === 'KOR' && !!target ||
    player.hero === 'SIS' && !!target ||
    player.hero === 'KILIT' && !!target ||
    player.hero === 'ATMACA' && !!target && distance(player, target) <= BALANCE.skills.atmacaShock.range ||
    player.hero === 'DEMIR' && !!target && distance(player, target) <= BALANCE.skills.demirCharge.distance ||
    player.hero === 'UMAY' && (allyToHeal !== undefined || target !== undefined) ||
    player.hero === 'VEGA' && !!target ||
    player.hero === 'BORA' && !!target
  );
  const ultimateTarget = player.hero === 'UMAY' ? downAlly : target;
  return {
    moveX, moveY, aimX: (ultimateTarget ?? skillAim ?? aim).x, aimY: (ultimateTarget ?? skillAim ?? aim).y,
    fire: (!!target || player.hero === 'UMAY' && !!allyToHeal) &&
      distance(player, player.hero === 'UMAY' && allyToHeal ? allyToHeal : target!) <= BALANCE.heroes[player.hero].range,
    interact: carrierReadyToPlant || direct < 1,
    skill1,
    skill2,
    ultimate: ultimateReady && (player.hero === 'UMAY' ? !!downAlly : !!target),
  };
}

function addAbilityEffect(
  state: MatchState,
  owner: PlayerState,
  values: Omit<AbilityEffect, 'id' | 'ownerId' | 'ownerTeam' | 'damageRemainder' | 'triggered'>,
): void {
  state.abilityEffects.push({
    ...values,
    id: `${owner.id}-${state.round}-${state.abilityEffects.length}`,
    ownerId: owner.id,
    ownerTeam: owner.team,
    damageRemainder: 0,
    triggered: false,
  });
}

function healPlayer(source: PlayerState, target: PlayerState, amount: number): number {
  if (!target.alive || amount <= 0) return 0;
  const healed = Math.min(BALANCE.heroes[target.hero].hp - target.hp, amount);
  target.hp += healed;
  if (healed > 0) source.matchHealing += healed;
  if (source.hero === 'UMAY' && source !== target && healed > 0) {
    source.hp = Math.min(BALANCE.heroes[source.hero].hp, source.hp + healed * 0.3);
  }
  return healed;
}

function applySlow(target: PlayerState, multiplier: number, duration: number): void {
  if (!target.alive || duration <= 0) return;
  const adjustedMultiplier = target.hero === 'DEMIR' ? 1 - (1 - multiplier) / 2 : multiplier;
  if (target.slowTime <= 0 || adjustedMultiplier < target.slowMultiplier) {
    target.slowMultiplier = adjustedMultiplier;
  }
  target.slowTime = Math.max(target.slowTime, duration);
}

function affectedBy(effect: AbilityEffect, target: PlayerState): boolean {
  if (effect.kind === 'line' && effect.endX !== undefined && effect.endY !== undefined) {
    return pointToSegment(target, effect, { x: effect.endX, y: effect.endY }) <= (effect.width ?? effect.radius);
  }
  return distance(target, effect) <= effect.radius;
}

function processAbilityEffects(state: MatchState, delta: number): void {
  for (const effect of state.abilityEffects) {
    if (effect.warning > 0) {
      effect.warning = Math.max(0, effect.warning - delta);
      if (effect.warning > 0) continue;
    }
    if (effect.duration <= 0) continue;
    const owner = state.players.find(player => player.id === effect.ownerId);
    effect.duration = Math.max(0, effect.duration - delta);
    if (effect.mode === 'ray' || effect.mode === 'damage-stun') {
      if (effect.triggered) continue;
      effect.triggered = true;
      for (const target of state.players) {
        if (!target.alive || target.team === effect.ownerTeam || !affectedBy(effect, target)) continue;
        if (effect.mode !== 'ray' && !hasLineOfSight(state, effect, target)) continue;
        if (effect.damage) applyDamage(state, target, effect.damage, owner);
        if (effect.statusDuration) target.stunned = Math.max(target.stunned, effect.statusDuration);
      }
      continue;
    }
    for (const target of state.players) {
      if (!target.alive || !affectedBy(effect, target)) continue;
      if (effect.mode === 'reveal' && target.team !== effect.ownerTeam) {
        target.revealTeam = effect.ownerTeam;
        target.revealed = Math.max(target.revealed, effect.duration + delta);
      } else if (effect.mode === 'blind' && target.team !== effect.ownerTeam && hasLineOfSight(state, effect, target)) {
        target.blind = Math.max(target.blind, effect.duration + delta);
      } else if (effect.mode === 'heal' && target.team === effect.ownerTeam && owner) {
        healPlayer(owner, target, (effect.healPerSecond ?? 0) * delta);
      } else if (effect.mode === 'slow' && target.team !== effect.ownerTeam) {
        applySlow(target, effect.slowMultiplier ?? 1, effect.duration + delta);
      } else if (effect.mode === 'vortex' && target.team !== effect.ownerTeam && owner) {
        const dx = effect.x - target.x;
        const dy = effect.y - target.y;
        const length = Math.hypot(dx, dy) || 1;
        const nx = target.x + dx / length * BALANCE.skills.boraVortex.pullSpeed * delta;
        const ny = target.y + dy / length * BALANCE.skills.boraVortex.pullSpeed * delta;
        if (walkableCircle(state, nx, ny)) { target.x = nx; target.y = ny; }
      } else if (effect.mode === 'storm' && target.team !== effect.ownerTeam) {
        effect.damageRemainder += (effect.damagePerSecond ?? 0) * delta;
        const damage = Math.floor(effect.damageRemainder);
        if (damage > 0) {
          effect.damageRemainder -= damage;
          applyDamage(state, target, damage, owner);
        }
      }
    }
  }
  state.abilityEffects = state.abilityEffects.filter(effect => effect.duration > 0);
}

function demirCleave(
  state: MatchState,
  player: PlayerState,
  aim: Point,
  historicalPositions?: ReadonlyMap<string, Point>,
): void {
  const direction = Math.atan2(aim.y - player.y, aim.x - player.x);
  for (const target of state.players) {
    const position = historicalPositions?.get(target.id) ?? target;
    if (!target.alive || target.team === player.team || distance(player, position) > BALANCE.heroes.DEMIR.range ||
      !hasLineOfSight(state, player, position, player)) continue;
    const angle = Math.atan2(position.y - player.y, position.x - player.x);
    let difference = Math.abs(direction - angle);
    difference = Math.min(difference, Math.PI * 2 - difference);
    if (difference <= BALANCE.heroes.DEMIR.coneRadians / 2) {
      applyDamage(state, target, BALANCE.heroes.DEMIR.damage, player);
    }
  }
}

function fireUmayStaff(
  state: MatchState,
  player: PlayerState,
  aim: Point,
  historicalPositions?: ReadonlyMap<string, Point>,
): void {
  const dx = aim.x - player.x;
  const dy = aim.y - player.y;
  const length = Math.hypot(dx, dy) || 1;
  const range = BALANCE.heroes.UMAY.range;
  const end = { x: player.x + dx / length * range, y: player.y + dy / length * range };
  const target = state.players
    .map(candidate => ({ candidate, position: historicalPositions?.get(candidate.id) ?? candidate }))
    .filter(({ candidate, position }) => candidate.alive && distance(player, position) <= range &&
      candidate !== player &&
      (candidate.team !== player.team || candidate.hp < BALANCE.heroes[candidate.hero].hp) &&
      hasLineOfSight(state, player, position, player))
    .map(({ candidate, position }) => {
      const t = Math.max(0, Math.min(1,
        ((position.x - player.x) * (end.x - player.x) + (position.y - player.y) * (end.y - player.y)) / (range * range)));
      const nearest = { x: player.x + (end.x - player.x) * t, y: player.y + (end.y - player.y) * t };
      return { candidate, position, t, miss: distance(nearest, position) };
    })
    .filter(hit => hit.miss <= BALANCE.player.radius && hit.t < 1)
    .sort((a, b) => a.t - b.t)[0];
  if (!target) return;
  if (target.candidate.team === player.team) {
    healPlayer(player, target.candidate, BALANCE.heroes.UMAY.heal);
  } else {
    const precision = distance(target.position, aim) <= BALANCE.player.precisionRadius;
    const damage = Math.ceil(BALANCE.heroes.UMAY.damage * (precision ? BALANCE.player.precisionMultiplier : 1));
    applyDamage(state, target.candidate, damage, player, precision);
  }
}

function fireWeapon(
  state: MatchState,
  player: PlayerState,
  aim: Point,
  damageOverride?: number,
  historicalPositions?: ReadonlyMap<string, Point>,
): void {
  player.ammo--;
  player.shotAngle = Math.atan2(aim.y - player.y, aim.x - player.x);
  player.fireCooldown = BALANCE.heroes[player.hero].fireInterval /
    (player.hero === 'KOR' && player.ultimateTime > 0 ? BALANCE.skills.korUltimate.fireRateMultiplier : 1);
  player.shotReveal = BALANCE.player.shotRevealDuration;
  player.shotFlash = BALANCE.feedback.muzzleFlashDuration;
  player.shotsFired++;
  if (player.hero === 'DEMIR') {
    demirCleave(state, player, aim, historicalPositions);
    return;
  }
  if (player.hero === 'UMAY') {
    fireUmayStaff(state, player, aim, historicalPositions);
    return;
  }
  const weapon = BALANCE.heroes[player.hero];
  const pellets = 'pellets' in weapon ? weapon.pellets : 1;
  const blastRadius = player.hero === 'BORA'
    ? player.shotsFired % 3 === 0 ? BALANCE.heroes.BORA.everyThirdBlastRadius : BALANCE.heroes.BORA.blastRadius
    : 0;
  for (let shot = 0; shot < pellets; shot++) {
    const spread = pellets === 1 ? 0 : (shot - (pellets - 1) / 2) * BALANCE.skills.projectileSpreadRadians;
    const angle = Math.atan2(aim.y - player.y, aim.x - player.x) + spread;
    hitTarget(
      state, player,
      { x: player.x + Math.cos(angle) * weapon.range, y: player.y + Math.sin(angle) * weapon.range },
      damageOverride, blastRadius, historicalPositions,
    );
  }
}

function demirCharge(state: MatchState, player: PlayerState, aim: Point): void {
  const dx = aim.x - player.x;
  const dy = aim.y - player.y;
  const length = Math.hypot(dx, dy) || 1;
  const travel = Math.min(BALANCE.skills.demirCharge.distance, length);
  const steps = Math.ceil(travel / BALANCE.player.collisionStep);
  for (let index = 1; index <= steps; index++) {
    const nx = player.x + dx / length * travel / steps;
    const ny = player.y + dy / length * travel / steps;
    const collision = state.players.find(target => target.alive && target.team !== player.team &&
      distance({ x: nx, y: ny }, target) < BALANCE.player.radius * 2);
    if (collision) {
      applyDamage(state, collision, BALANCE.skills.demirCharge.damage, player);
      const pushX = collision.x + dx / length * BALANCE.skills.demirCharge.knockback;
      const pushY = collision.y + dy / length * BALANCE.skills.demirCharge.knockback;
      if (collision.hero !== 'DEMIR' && walkableCircle(state, pushX, pushY)) { collision.x = pushX; collision.y = pushY; }
      break;
    }
    if (!walkableCircle(state, nx, ny)) break;
    player.x += dx / length * travel / steps;
    player.y += dy / length * travel / steps;
  }
}

function useSkillOne(state: MatchState, player: PlayerState, action: PlayerInput): void {
  if (!action.skill1 || action.skillCancel || player.skillCooldown > 0 || player.reload > 0 || player.stunned > 0) return;
  const aim = { x: action.aimX, y: action.aimY };
  if (player.hero === 'KOR') {
    const length = Math.hypot(aim.x - player.x, aim.y - player.y) || 1;
    const destination = {
      x: player.x + (aim.x - player.x) / length * BALANCE.skills.korDash.distance,
      y: player.y + (aim.y - player.y) / length * BALANCE.skills.korDash.distance,
    };
    if (player.rooted === 0 && walkableCircle(state, destination.x, destination.y)) {
      player.x = destination.x;
      player.y = destination.y;
      player.skillCooldown = BALANCE.skills.korDash.cooldown;
    }
  } else if (player.hero === 'SIS' && player.smokeCharges > 0 &&
    distance(player, aim) <= BALANCE.skills.sisSmoke.range && hasLineOfSight(state, player, aim, player)) {
    state.smokeFields.push({
      ...aim, kind: 'smoke', radius: BALANCE.skills.sisSmoke.radius,
      duration: BALANCE.skills.sisSmoke.duration, ownerTeam: player.team, ownerId: player.id,
    });
    player.smokeCharges--;
    player.smokeRecharge = player.smokeCharges < 2 ? BALANCE.skills.sisSmoke.cooldown : 0;
    player.skillCooldown = BALANCE.skills.sisSmoke.cooldown;
  } else if (player.hero === 'KILIT' && player.trapsPlaced < BALANCE.skills.kilitTrap.limit &&
    cellAt(aim.x, aim.y, state.mapId) !== '#' && distance(player, aim) <= BALANCE.skills.kilitTrap.placementRange) {
    state.smokeFields.push({
      ...aim, kind: 'trap', radius: BALANCE.skills.kilitTrap.radius,
      duration: BALANCE.skills.kilitTrap.duration, ownerTeam: player.team, ownerId: player.id,
    });
    player.trapsPlaced++;
    player.skillCooldown = BALANCE.skills.kilitTrap.cooldown;
  } else if (player.hero === 'ATMACA' &&
    distance(player, aim) <= BALANCE.skills.atmacaScan.range && hasLineOfSight(state, player, aim, player)) {
    addAbilityEffect(state, player, {
      ...aim, kind: 'circle', mode: 'reveal', radius: BALANCE.skills.atmacaScan.radius,
      warning: distance(player, aim) / BALANCE.skills.atmacaScan.projectileSpeed,
      duration: BALANCE.skills.atmacaScan.duration,
    });
    player.skillCooldown = BALANCE.skills.atmacaScan.cooldown;
  } else if (player.hero === 'DEMIR') {
    player.shieldHp = BALANCE.skills.demirShield.hp;
    player.shieldTime = BALANCE.skills.demirShield.duration;
    player.shieldAngle = Math.atan2(aim.y - player.y, aim.x - player.x);
    player.skillCooldown = BALANCE.skills.demirShield.cooldown;
  } else if (player.hero === 'UMAY' &&
    distance(player, aim) <= BALANCE.skills.umayHeal.range && cellAt(aim.x, aim.y, state.mapId) !== '#' &&
    hasLineOfSight(state, player, aim, player)) {
    addAbilityEffect(state, player, {
      ...aim, kind: 'circle', mode: 'heal', radius: BALANCE.skills.umayHeal.radius,
      warning: BALANCE.skills.umayHeal.warning, duration: BALANCE.skills.umayHeal.duration,
      healPerSecond: BALANCE.skills.umayHeal.healPerSecond,
    });
    player.skillCooldown = BALANCE.skills.umayHeal.cooldown;
  } else if (player.hero === 'VEGA') {
    const dx = player.x - aim.x;
    const dy = player.y - aim.y;
    const length = Math.hypot(dx, dy);
    const destination = {
      x: player.x + dx / (length || 1) * BALANCE.skills.vegaBackstep.distance,
      y: player.y + dy / (length || 1) * BALANCE.skills.vegaBackstep.distance,
    };
    if (length > 0 && walkableCircle(state, destination.x, destination.y)) {
      player.x = destination.x;
      player.y = destination.y;
      player.skillCooldown = BALANCE.skills.vegaBackstep.cooldown;
    }
  } else if (player.hero === 'BORA' &&
    distance(player, aim) <= BALANCE.skills.boraLightning.range && cellAt(aim.x, aim.y, state.mapId) !== '#' &&
    hasLineOfSight(state, player, aim, player)) {
    addAbilityEffect(state, player, {
      x: player.x, y: player.y, endX: aim.x, endY: aim.y, kind: 'line', mode: 'damage-stun',
      radius: BALANCE.skills.boraLightning.width, width: BALANCE.skills.boraLightning.width,
      warning: BALANCE.skills.boraLightning.warning, duration: 0.1, damage: BALANCE.skills.boraLightning.damage,
    });
    player.skillCooldown = BALANCE.skills.boraLightning.cooldown;
  }
}

function useSkillTwo(state: MatchState, player: PlayerState, action: PlayerInput): void {
  if (!action.skill2 || action.skillCancel || player.skillCooldown2 > 0 || player.reload > 0 || player.stunned > 0) return;
  const center = { x: action.aimX, y: action.aimY };
  if (player.hero === 'KOR' && distance(player, center) <= BALANCE.skills.korFlash.range && cellAt(center.x, center.y, state.mapId) !== '#') {
    addAbilityEffect(state, player, {
      ...center, kind: 'circle', mode: 'blind', radius: BALANCE.skills.korFlash.radius,
      warning: 0, duration: BALANCE.skills.korFlash.duration,
    });
    player.skillCooldown2 = BALANCE.skills.korFlash.cooldown;
  } else if (player.hero === 'SIS' && distance(player, center) <= BALANCE.skills.sisToxic.range &&
    cellAt(center.x, center.y, state.mapId) !== '#') {
    state.smokeFields.push({
      ...center, kind: 'toxic', radius: BALANCE.skills.sisToxic.radius,
      duration: BALANCE.skills.sisToxic.duration, ownerTeam: player.team, ownerId: player.id, damageRemainder: 0,
    });
    player.skillCooldown2 = BALANCE.skills.sisToxic.cooldown;
  } else if (player.hero === 'KILIT' && cellAt(center.x, center.y, state.mapId) !== '#' &&
    distance(player, center) <= BALANCE.skills.kilitWall.range && hasLineOfSight(state, player, center, player)) {
    const dx = center.x - player.x;
    const dy = center.y - player.y;
    const length = Math.hypot(dx, dy) || 1;
    const perpendicularX = -dy / length * BALANCE.skills.kilitWall.length / 2;
    const perpendicularY = dx / length * BALANCE.skills.kilitWall.length / 2;
    const endX = center.x + perpendicularX;
    const endY = center.y + perpendicularY;
    if (cellAt(endX, endY, state.mapId) !== '#' && cellAt(center.x - perpendicularX, center.y - perpendicularY, state.mapId) !== '#') {
      state.smokeFields.push({
        ...center, kind: 'wall', radius: BALANCE.skills.kilitWall.thickness,
        duration: BALANCE.skills.kilitWall.duration, ownerTeam: player.team, ownerId: player.id,
        endX, endY,
      });
      player.skillCooldown2 = BALANCE.skills.kilitWall.cooldown;
    }
  } else if (player.hero === 'ATMACA' && distance(player, center) <= BALANCE.skills.atmacaShock.range &&
    hasLineOfSight(state, player, center, player)) {
    addAbilityEffect(state, player, {
      ...center, kind: 'circle', mode: 'damage-stun', radius: 0.35,
      warning: distance(player, center) / BALANCE.skills.atmacaShock.projectileSpeed,
      duration: 0.1, damage: BALANCE.skills.atmacaShock.damage,
      statusDuration: BALANCE.skills.atmacaShock.stun,
    });
    player.skillCooldown2 = BALANCE.skills.atmacaShock.cooldown;
  } else if (player.hero === 'DEMIR' && distance(player, center) > 0 &&
    distance(player, center) <= BALANCE.skills.demirCharge.distance && hasLineOfSight(state, player, center, player)) {
    demirCharge(state, player, center);
    player.skillCooldown2 = BALANCE.skills.demirCharge.cooldown;
  } else if (player.hero === 'UMAY') {
    const target = state.players
      .filter(candidate => candidate.alive && candidate.team === player.team &&
        distance(candidate, center) <= BALANCE.player.radius + 0.5 &&
        distance(player, candidate) <= BALANCE.skills.umayWind.range &&
        hasLineOfSight(state, player, candidate, player))
      .sort((a, b) => distance(a, center) - distance(b, center))[0];
    if (target) {
      target.slowTime = 0;
      target.slowMultiplier = 1;
      target.rooted = 0;
      target.speedTime = BALANCE.skills.umayWind.duration;
      target.speedMultiplier = BALANCE.skills.umayWind.speedMultiplier;
      player.skillCooldown2 = BALANCE.skills.umayWind.cooldown;
    }
  } else if (player.hero === 'VEGA' && player.iceTrapsPlaced < BALANCE.skills.vegaMine.perRoundLimit &&
    !state.smokeFields.some(field => field.kind === 'ice' && field.ownerId === player.id) &&
    distance(player, center) <= BALANCE.skills.vegaMine.range && cellAt(center.x, center.y, state.mapId) !== '#') {
    state.smokeFields.push({
      ...center, kind: 'ice', radius: 0.18, duration: BALANCE.skills.vegaMine.duration,
      ownerTeam: player.team, ownerId: player.id, hp: BALANCE.skills.vegaMine.hp,
    });
    player.iceTrapsPlaced++;
    player.skillCooldown2 = BALANCE.skills.vegaMine.cooldown;
  } else if (player.hero === 'BORA' && distance(player, center) <= BALANCE.skills.boraVortex.range &&
    cellAt(center.x, center.y, state.mapId) !== '#' && hasLineOfSight(state, player, center, player)) {
    addAbilityEffect(state, player, {
      ...center, kind: 'circle', mode: 'vortex', radius: BALANCE.skills.boraVortex.radius,
      warning: BALANCE.skills.boraVortex.warning, duration: BALANCE.skills.boraVortex.duration,
    });
    player.skillCooldown2 = BALANCE.skills.boraVortex.cooldown;
  }
}

function useUltimate(state: MatchState, player: PlayerState, action: PlayerInput, delta: number): void {
  if (!action.ultimate || action.skillCancel || player.reload > 0 || player.stunned > 0) {
    if (player.hero === 'UMAY') {
      player.reviveProgress = 0;
      player.reviveTargetId = undefined;
      player.reviveInterrupted = false;
    }
    return;
  }
  const cost = BALANCE.ultimateCost[player.hero];
  const aim = { x: action.aimX, y: action.aimY };
  if (player.hero === 'UMAY') {
    if (player.ultimateUsedThisRound || player.ultimateCharge < cost || player.reviveInterrupted) {
      player.reviveInterrupted = false;
      return;
    }
    const target = state.players.find(candidate => !candidate.alive && candidate.team === player.team &&
      distance(player, candidate) <= BALANCE.skills.umayRevive.range &&
      distance(candidate, aim) <= BALANCE.player.radius + 0.5);
    if (!target) {
      player.reviveProgress = 0;
      player.reviveTargetId = undefined;
      return;
    }
    if (player.reviveTargetId !== target.id) {
      player.reviveTargetId = target.id;
      player.reviveProgress = 0;
    }
    player.reviveProgress += delta;
    if (player.reviveProgress >= BALANCE.skills.umayRevive.channel) {
      target.alive = true;
      target.hp = BALANCE.skills.umayRevive.health;
      target.reviveProgress = 0;
      target.reviveTargetId = undefined;
      player.ultimateCharge -= cost;
      player.ultimateUsedThisRound = true;
      player.reviveProgress = 0;
      player.reviveTargetId = undefined;
    }
    return;
  }
  if (player.ultimateCharge < cost) return;
  if (player.hero === 'SIS' &&
    (distance(player, aim) > BALANCE.skills.sisBlackout.range || cellAt(aim.x, aim.y, state.mapId) === '#')) return;
  if (player.hero === 'KILIT' &&
    (distance(player, aim) > 3 || cellAt(aim.x, aim.y, state.mapId) === '#' || !hasLineOfSight(state, player, aim, player))) return;
  if (player.hero === 'BORA' &&
    (distance(player, aim) > BALANCE.skills.boraStorm.range || cellAt(aim.x, aim.y, state.mapId) === '#' ||
      !hasLineOfSight(state, player, aim, player))) return;
  if (player.hero === 'VEGA' && distance(player, aim) === 0) return;

  player.ultimateCharge -= cost;
  if (player.hero === 'KOR') {
    player.ultimateTime = BALANCE.skills.korUltimate.duration;
  } else if (player.hero === 'SIS') {
    state.smokeFields.push({
      ...aim, kind: 'blackout', radius: BALANCE.skills.sisBlackout.radius,
      duration: BALANCE.skills.sisBlackout.duration, ownerTeam: player.team, ownerId: player.id,
    });
  } else if (player.hero === 'ATMACA') {
    for (const target of state.players) {
      if (target.alive && target.team !== player.team) {
        target.revealTeam = player.team;
        target.revealed = Math.max(target.revealed, BALANCE.skills.atmacaUltimate.duration);
      }
    }
  } else if (player.hero === 'KILIT') {
    state.smokeFields.push({
      ...aim, kind: 'turret', radius: BALANCE.skills.kilitTurret.radius,
      duration: BALANCE.skills.kilitTurret.duration, ownerTeam: player.team, ownerId: player.id,
      hp: BALANCE.skills.kilitTurret.hp,
    });
  } else if (player.hero === 'DEMIR') {
    addAbilityEffect(state, player, {
      x: player.x, y: player.y, kind: 'circle', mode: 'damage-stun',
      radius: BALANCE.skills.demirUltimate.radius, warning: BALANCE.skills.demirUltimate.warning,
      duration: 0.1, damage: BALANCE.skills.demirUltimate.damage,
      statusDuration: BALANCE.skills.demirUltimate.stun,
    });
  } else if (player.hero === 'VEGA') {
    const dx = aim.x - player.x;
    const dy = aim.y - player.y;
    const length = Math.hypot(dx, dy);
    const range = Math.min(length, mapFor(state.mapId)[0]!.length);
    addAbilityEffect(state, player, {
      x: player.x, y: player.y, endX: player.x + dx / length * range, endY: player.y + dy / length * range,
      kind: 'line', mode: 'ray', radius: 0.14, width: 0.14,
      warning: BALANCE.skills.vegaRay.warning, duration: 0.1, damage: BALANCE.skills.vegaRay.damage,
    });
  } else if (player.hero === 'BORA') {
    addAbilityEffect(state, player, {
      ...aim, kind: 'circle', mode: 'storm', radius: BALANCE.skills.boraStorm.radius,
      warning: BALANCE.skills.boraStorm.warning, duration: BALANCE.skills.boraStorm.duration,
      damagePerSecond: BALANCE.skills.boraStorm.damagePerSecond,
    });
  }
}

function resetRound(state: MatchState): void {
  state.round++;
  if (state.round > BALANCE.round.maxRounds || Object.values(state.score).some(score => score >= BALANCE.round.roundsToWin)) {
    state.phase = 'finished';
    state.winner = state.score.sun > state.score.moon ? 'sun' : 'moon';
    return;
  }
  if (state.round === BALANCE.round.bestOfSidesSwitchAfter + 1) state.attackers = otherTeam(state.attackers);
  if (state.round === BALANCE.round.maxRounds) state.attackers = state.startingAttackers;
  state.phase = 'preparation';
  state.phaseTime = BALANCE.round.preparation;
  state.roundTime = BALANCE.round.duration;
  state.roundWinner = undefined;
  state.echoMarkers = [];
  state.smokeFields = [];
  state.abilityEffects = [];
  for (const player of state.players) {
    player.alive = true;
    player.hp = BALANCE.heroes[player.hero].hp;
    player.ammo = BALANCE.heroes[player.hero].magazine;
    player.reload = 0;
    player.plantProgress = 0;
    player.defuseProgress = 0;
    player.echoUsed = false;
    player.trapsPlaced = 0;
    player.iceTrapsPlaced = 0;
    player.ultimateUsedThisRound = false;
    player.smokeCharges = player.hero === 'SIS' ? 2 : 0;
    player.smokeRecharge = 0;
    player.revealTeam = undefined;
    player.revealed = 0;
    player.blind = 0;
    player.rooted = 0;
    player.stunned = 0;
    player.slowTime = 0;
    player.slowMultiplier = 1;
    player.speedTime = 0;
    player.speedMultiplier = 1;
    player.shieldHp = 0;
    player.shieldTime = 0;
    player.weaponCharge = 0;
    player.stationaryTime = 0;
    player.shotsFired = 0;
    player.reviveTargetId = undefined;
    player.reviveProgress = 0;
    player.reviveInterrupted = false;
    player.ultimateTime = 0;
    player.hitConfirm = 0;
    player.hitConfirmPrecision = false;
    player.shotFlash = 0;
    player.ultimateCharge = Math.min(BALANCE.ultimateCost[player.hero], player.ultimateCharge + BALANCE.ultimate.roundStartCharge);
    const spawn = spawnFor(player.team === state.attackers, Number(player.id.at(-1)), state.mapId);
    player.x = spawn.x;
    player.y = spawn.y;
  }
  const carrier = state.players.find(player => player.team === state.attackers)!;
  state.core = { status: 'carried', carrierId: carrier.id, x: carrier.x, y: carrier.y, fuse: 0, defuseProgress: 0 };
}

function finishRound(state: MatchState, winner: Team): void {
  if (state.phase === 'round-result' || state.phase === 'finished') return;
  state.score[winner]++;
  state.roundWinner = winner;
  state.phase = 'round-result';
  state.phaseTime = BALANCE.round.resultPause;
}

export function tickGame(state: MatchState, input: PlayerInput, delta = 1 / BALANCE.tickRate): MatchState {
  const human = state.players.find(player => player.human);
  return tickGameWithInputs(state, new Map(human ? [[human.id, input]] : []), delta);
}

export function tickGameWithInputs(
  state: MatchState,
  playerInputs: ReadonlyMap<string, PlayerInput>,
  delta = 1 / BALANCE.tickRate,
  historicalPositionsByShooter?: ReadonlyMap<string, ReadonlyMap<string, Point>>,
): MatchState {
  if (state.phase === 'finished') return state;
  if (state.phase === 'hero-select') {
    state.phaseTime = Math.max(0, state.phaseTime - delta);
    if (state.phaseTime === 0) confirmHeroSelection(state);
    return state;
  }
  const actionFor = (player: PlayerState): PlayerInput => player.isBot
    ? state.trainingMode ? { moveX: 0, moveY: 0, aimX: player.x, aimY: player.y } : botInput(state, player)
    : playerInputs.get(player.id) ?? { moveX: 0, moveY: 0, aimX: player.x, aimY: player.y };
  if (state.phase === 'active') {
    for (const player of state.players) {
      const echo = playerInputs.get(player.id)?.echo;
      if (!echo || player.alive || player.echoUsed) continue;
      const point = {
        x: Math.max(1, Math.min(mapFor(state.mapId)[0]!.length - 2, echo.x)),
        y: Math.max(1, Math.min(mapFor(state.mapId).length - 2, echo.y)),
      };
      if (isWalkable(point.x, point.y, state.mapId)) {
        const marker: EchoMarker = {
          ownerTeam: player.team, ownerId: player.id, ...point, warning: BALANCE.echo.warning, reveal: 0,
        };
        state.echoMarkers.push(marker);
        player.echoUsed = true;
      }
    }
  }
  if (state.phase === 'active') {
    for (const player of state.players) {
      if (player.isBot && !player.alive && !player.echoUsed &&
        state.players.some(teammate => teammate.alive && teammate.team === player.team)) {
        state.echoMarkers.push({
          ownerTeam: player.team,
          ownerId: player.id,
          x: player.x,
          y: player.y,
          warning: BALANCE.echo.warning,
          reveal: 0,
        });
        player.echoUsed = true;
      }
    }
  }
  if (state.phase === 'preparation') {
    state.phaseTime -= delta;
    for (const player of state.players) {
      if (!player.alive) continue;
      const action = actionFor(player);
      const home = spawnFor(player.team === state.attackers, 1, state.mapId);
      const before = { x: player.x, y: player.y };
      const beforeMove = { x: player.x, y: player.y };
      movePlayer(state, player, action.moveX, action.moveY, delta);
      player.stationaryTime = distance(beforeMove, player) > BALANCE.player.interactionMovementThreshold
        ? 0 : player.stationaryTime + delta;
      if (distance(player, home) > BALANCE.round.preparationMovementRadius) { player.x = before.x; player.y = before.y; }
      if (state.core.status === 'carried' && state.core.carrierId === player.id) {
        state.core.x = player.x;
        state.core.y = player.y;
      }
    }
    if (state.phaseTime <= 0) {
      state.phase = 'active';
      state.phaseTime = state.roundTime;
    }
    return state;
  } else if (state.phase === 'round-result') {
    state.phaseTime -= delta;
    if (state.phaseTime <= 0) resetRound(state);
    return state;
  } else if (state.phase === 'active') {
    if (state.trainingMode === 'range') state.roundTime = BALANCE.round.duration;
    else state.roundTime = Math.max(0, state.roundTime - delta);
  }
  if (state.phase !== 'active') return state;

  state.smokeFields = state.smokeFields.filter(smoke => (smoke.duration -= delta) > 0);
  for (const marker of state.echoMarkers) {
    if (marker.warning > 0) {
      marker.warning = Math.max(0, marker.warning - delta);
      if (marker.warning === 0) {
        marker.reveal = BALANCE.echo.reveal;
        const owner = state.players.find(player => player.id === marker.ownerId);
        if (owner) {
          owner.matchEchoReveals += state.players.filter(player =>
            player.alive && player.team !== marker.ownerTeam && distance(player, marker) <= BALANCE.echo.radius).length;
        }
      }
    } else marker.reveal = Math.max(0, marker.reveal - delta);
  }
  state.echoMarkers = state.echoMarkers.filter(marker => marker.warning > 0 || marker.reveal > 0);

  let defuserActive = false;
  for (const player of state.players) {
    player.blind = Math.max(0, player.blind - delta);
    player.rooted = Math.max(0, player.rooted - delta);
    player.stunned = Math.max(0, player.stunned - delta);
    player.speedTime = Math.max(0, player.speedTime - delta);
    player.shieldTime = Math.max(0, player.shieldTime - delta);
    player.slowTime = Math.max(0, player.slowTime - delta);
    if (player.slowTime === 0) player.slowMultiplier = 1;
    player.revealed = Math.max(0, player.revealed - delta);
    if (player.revealed === 0) player.revealTeam = undefined;
    player.ultimateTime = Math.max(0, player.ultimateTime - delta);
    player.hitConfirm = Math.max(0, player.hitConfirm - delta);
  }
  for (const field of state.smokeFields) {
    if (field.kind === 'trap') {
      const trapped = state.players.find(target => target.alive && target.team !== field.ownerTeam &&
        distance(target, field) <= BALANCE.skills.kilitTrap.triggerRange);
      if (trapped) {
        trapped.rooted = Math.max(trapped.rooted, BALANCE.skills.kilitTrap.rootDuration);
        trapped.shotReveal = Math.max(trapped.shotReveal, BALANCE.skills.kilitTrap.rootDuration);
        trapped.revealTeam = field.ownerTeam;
        trapped.revealed = Math.max(trapped.revealed, BALANCE.skills.kilitTrap.rootDuration);
        field.duration = 0;
      }
    } else if (field.kind === 'ice') {
      const trapped = state.players.find(target => target.alive && target.team !== field.ownerTeam &&
        distance(target, field) <= BALANCE.skills.vegaMine.triggerRange);
      if (trapped) {
        applySlow(trapped, 1 - BALANCE.skills.vegaMine.slow, BALANCE.skills.vegaMine.slowDuration);
        field.duration = 0;
      }
    } else if (field.kind === 'toxic') {
      field.damageRemainder = (field.damageRemainder ?? 0) + BALANCE.skills.sisToxic.damagePerSecond * delta;
      const damage = Math.floor(field.damageRemainder);
      for (const target of state.players) {
        if (target.alive && target.team !== field.ownerTeam && distance(target, field) <= field.radius) {
          applySlow(target, 1 - BALANCE.skills.sisToxic.slow, delta);
        }
      }
      if (damage > 0) {
        field.damageRemainder -= damage;
        for (const target of state.players) {
          if (target.alive && target.team !== field.ownerTeam && distance(target, field) <= field.radius) {
            applyDamage(state, target, damage);
          }
        }
      }
    } else if (field.kind === 'turret') {
      field.fireCooldown = Math.max(0, (field.fireCooldown ?? 0) - delta);
      if (!field.fireCooldown) {
        const target = visibleEnemies(state, field.ownerTeam)
          .filter(enemy => distance(field, enemy) <= BALANCE.skills.kilitTurret.range)
          .sort((a, b) => distance(field, a) - distance(field, b))[0];
        if (target) {
          if (hasLineOfSight(state, field, target)) applyDamage(state, target, BALANCE.skills.kilitTurret.damage);
          field.fireCooldown = BALANCE.skills.kilitTurret.interval;
        }
      }
    }
  }
  state.smokeFields = state.smokeFields.filter(field => field.duration > 0);

  const actions = new Map<string, PlayerInput>();
  for (const player of state.players) {
    if (!player.alive) continue;
    const action = actionFor(player);
    actions.set(player.id, action);
    player.shotReveal = Math.max(0, player.shotReveal - delta);
    player.fireCooldown = Math.max(0, player.fireCooldown - delta);
    player.shotFlash = Math.max(0, player.shotFlash - delta);
    player.damageFlash = Math.max(0, player.damageFlash - delta);
    player.skillCooldown = Math.max(0, player.skillCooldown - delta);
    player.skillCooldown2 = Math.max(0, player.skillCooldown2 - delta);
    player.ultimateTime = Math.max(0, player.ultimateTime);
    if (player.hero === 'SIS' && player.smokeCharges < 2) {
      player.smokeRecharge = Math.max(0, player.smokeRecharge - delta);
      if (player.smokeRecharge === 0) {
        player.smokeCharges++;
        if (player.smokeCharges < 2) player.smokeRecharge = BALANCE.skills.sisSmoke.cooldown;
      }
    }
    if (player.reload > 0) {
      player.reload = Math.max(0, player.reload - delta);
      if (player.reload === 0) player.ammo = BALANCE.heroes[player.hero].magazine;
    } else if (player.ammo === 0) player.reload = BALANCE.heroes[player.hero].reload;
    const beforeMove = { x: player.x, y: player.y };
    movePlayer(state, player, action.moveX, action.moveY, delta);
    player.stationaryTime = distance(beforeMove, player) > BALANCE.player.interactionMovementThreshold
      ? 0 : player.stationaryTime + delta;
    if (action.reload && player.reload === 0 && player.ammo < BALANCE.heroes[player.hero].magazine) {
      player.reload = BALANCE.heroes[player.hero].reload;
    }
    const skillOneReady = player.skillCooldown === 0;
    const skillTwoReady = player.skillCooldown2 === 0;
    useSkillOne(state, player, action);
    useSkillTwo(state, player, action);
    if ((skillOneReady && player.skillCooldown > 0) || (skillTwoReady && player.skillCooldown2 > 0)) {
      player.skillCasts = (player.skillCasts ?? 0) + 1;
    }
    useUltimate(state, player, action, delta);
    if (player.hero === 'VEGA') {
      const chargeTime = BALANCE.heroes.VEGA.chargeTime;
      if (action.fire && player.reload === 0 && player.fireCooldown === 0 && player.ammo > 0 &&
        player.blind === 0 && player.stunned === 0 && player.shieldTime === 0) {
        player.weaponCharge = Math.min(chargeTime,
          player.weaponCharge + delta * (player.stationaryTime >= 0.5 ? 1.25 : 1));
        player.shotAngle = Math.atan2(action.aimY - player.y, action.aimX - player.x);
      } else if (!action.fire && player.weaponCharge > 0 && player.fireCooldown === 0 &&
        player.reload === 0 && player.ammo > 0 && player.blind === 0 && player.stunned === 0 && player.shieldTime === 0) {
        const fraction = Math.min(1, player.weaponCharge / chargeTime);
        const damage = BALANCE.heroes.VEGA.damage +
          (BALANCE.heroes.VEGA.maxDamage - BALANCE.heroes.VEGA.damage) * fraction;
        fireWeapon(state, player, { x: action.aimX, y: action.aimY }, damage,
          historicalPositionsByShooter?.get(player.id));
        player.weaponCharge = 0;
      }
    } else if (action.fire && player.reload === 0 && player.fireCooldown === 0 &&
      player.ammo > 0 && player.blind === 0 && player.stunned === 0 && player.shieldTime === 0) {
      fireWeapon(state, player, { x: action.aimX, y: action.aimY }, undefined,
        historicalPositionsByShooter?.get(player.id));
    }
  }

  processAbilityEffects(state, delta);

  for (const player of state.players) {
    const action = actions.get(player.id);
    if (!player.alive || !action) continue;
    if (state.core.status === 'dropped' && player.team === state.attackers &&
      distance(player, state.core) <= BALANCE.core.pickupRange) {
      state.core.status = 'carried';
      state.core.carrierId = player.id;
    }
    const movement = Math.hypot(action.moveX, action.moveY) > BALANCE.player.interactionMovementThreshold;
    const firing = !!action.fire;
    if (state.core.status === 'carried' && state.core.carrierId === player.id) {
      state.core.x = player.x;
      state.core.y = player.y;
      if (isAttack(state, player.team) && action.interact && player.stunned === 0 && !movement && !firing && player.damageFlash === 0 && withinSite(player, state.mapId) &&
        (state.trainingMode || state.roundTime > 0 || player.plantProgress > 0)) player.plantProgress += delta;
      else player.plantProgress = 0;
      if (player.plantProgress >= BALANCE.round.plant - delta * 1e-4) {
        state.core = { status: 'planted', x: player.x, y: player.y, fuse: BALANCE.round.coreFuse, defuseProgress: 0 };
        player.matchObjectiveActions++;
        player.ultimateCharge = Math.min(BALANCE.ultimateCost[player.hero], player.ultimateCharge + BALANCE.ultimate.plantCharge);
        player.plantProgress = 0;
      }
    }
    if (state.core.status === 'planted' && !isAttack(state, player.team) &&
      action.interact && player.stunned === 0 && !movement && !firing && player.damageFlash === 0 && distance(player, state.core) <= BALANCE.core.interactionRange) {
      player.defuseProgress = state.core.defuseProgress;
      defuserActive = true;
    } else player.defuseProgress = 0;
  }

  if (state.core.status === 'planted') {
    if (defuserActive) state.core.defuseProgress += delta;
    else if (state.core.defuseProgress > 0) {
      state.core.defuseProgress = state.core.defuseProgress < BALANCE.round.defuseCheckpoint
        ? 0 : BALANCE.round.defuseCheckpoint;
    }
    if (state.core.defuseProgress >= BALANCE.round.defuse - delta * 1e-4) {
      const defender = state.players.find(player => player.team !== state.attackers && player.defuseProgress > 0);
      if (defender) {
        defender.matchObjectiveActions++;
        defender.ultimateCharge = Math.min(
          BALANCE.ultimateCost[defender.hero], defender.ultimateCharge + BALANCE.ultimate.defuseCharge,
        );
      }
      finishRound(state, otherTeam(state.attackers));
      return state;
    }
  }
  if (state.core.status === 'planted' && !state.trainingMode) {
    state.core.fuse -= delta;
    if (state.core.fuse <= 0) { finishRound(state, state.attackers); return state; }
  }
  if (!state.trainingMode) {
    const living = (team: Team) => state.players.some(player => player.team === team && player.alive);
    if (!living('sun') && !living('moon')) { finishRound(state, state.core.status === 'planted' ? state.attackers : otherTeam(state.attackers)); return state; }
    if (!living(state.attackers) && state.core.status !== 'planted') { finishRound(state, otherTeam(state.attackers)); return state; }
    if (!living(otherTeam(state.attackers))) { finishRound(state, state.attackers); return state; }
    if (state.roundTime <= 0 && state.core.status !== 'planted') {
      const carrier = state.players.find(player => player.id === state.core.carrierId);
      if (!carrier?.plantProgress) finishRound(state, otherTeam(state.attackers));
    }
  }
  return state;
}

export function createEchoMarker(team: Team, x: number, y: number): EchoMarker {
  return { ownerTeam: team, x, y, warning: BALANCE.echo.warning, reveal: 0 };
}
