import { BALANCE, type Hero } from './balance';
import { cellAt, closestSite, distance, isWalkable, MARKET_MAP, pathStep, type Point, SPAWN_CELLS, SITE_CELLS } from './map';
import type { EchoMarker, MatchState, PlayerInput, PlayerState, Team } from './model';

const HEROES: Hero[] = ['KOR', 'SIS', 'KILIT'];
const otherTeam = (team: Team): Team => team === 'sun' ? 'moon' : 'sun';
const isAttack = (state: MatchState, team: Team): boolean => state.attackers === team;

function makePlayer(id: string, team: Team, hero: Hero, human: boolean, x: number, y: number): PlayerState {
  const stats = BALANCE.heroes[hero];
  return {
    id, team, hero, human, x, y, hp: stats.hp, alive: true, ammo: stats.magazine,
    reload: 0, fireCooldown: 0, shotFlash: 0, shotAngle: 0, lastDamage: 0, lastHitPrecision: false, hitConfirm: 0,
    hitConfirmPrecision: false,
    plantProgress: 0, defuseProgress: 0,
    echoUsed: false, shotReveal: 0, skillCooldown: 0, skillCooldown2: 0, damageFlash: 0,
    blind: 0, rooted: 0, ultimateCharge: BALANCE.ultimate.startingCharge, ultimateTime: 0, trapsPlaced: 0,
    smokeCharges: hero === 'SIS' ? 2 : 0, smokeRecharge: 0, revealed: 0,
    name: human ? 'OYUNCU' : `${hero} BOT`,
  };
}

export function visibleEffects(state: MatchState, team: Team): MatchState['smokeFields'] {
  return state.smokeFields.filter(field => field.ownerTeam === team ||
    field.kind !== 'trap' && tileVisible(state, team, field, field));
}

function spawnFor(isAttacker: boolean, index: number): Point {
  const list = isAttacker ? SPAWN_CELLS.attackers : SPAWN_CELLS.defenders;
  const center = list[Math.floor(list.length / 2)]!;
  const shift = index - 1;
  return { x: center.x + shift, y: center.y };
}

export function createMatch(hero: Hero = 'KOR', seed = Date.now()): MatchState {
  const attackers: Team = seed % 2 === 0 ? 'sun' : 'moon';
  const players: PlayerState[] = [];
  for (const team of ['sun', 'moon'] as const) {
    for (let index = 0; index < 3; index++) {
      const teammates = HEROES.filter(item => item !== hero);
      const selected = team === 'sun' ? index === 0 ? hero : teammates[index - 1]! : HEROES[index]!;
      const spawn = spawnFor(team === attackers, index);
      players.push(makePlayer(`${team}-${index}`, team, selected, team === 'sun' && index === 0, spawn.x, spawn.y));
    }
  }
  const carrier = players.find(player => player.team === attackers)!;
  return {
    players, phase: 'preparation', round: 1, score: { sun: 0, moon: 0 }, attackers, startingAttackers: attackers,
    roundTime: BALANCE.round.duration, phaseTime: BALANCE.round.preparation,
    core: { status: 'carried', carrierId: carrier.id, x: carrier.x, y: carrier.y, fuse: 0, defuseProgress: 0 },
    echoMarkers: [], smokeFields: [], notices: [],
  };
}

function withinSite(point: Point): boolean {
  return [...SITE_CELLS.A, ...SITE_CELLS.B].some(site => distance(point, site) <= BALANCE.core.interactionRange);
}

function canSee(state: MatchState, viewer: PlayerState, target: PlayerState): boolean {
  if (!viewer.alive || !target.alive || viewer.team === target.team) return false;
  if (target.revealTeam === viewer.team && target.revealed > 0) return true;
  if (state.echoMarkers.some(marker => marker.ownerTeam === viewer.team && marker.reveal > 0 &&
    distance(target, marker) <= BALANCE.echo.radius)) return true;
  if (state.smokeFields.some(field => field.kind === 'trap' && field.ownerTeam === viewer.team &&
    distance(target, field) <= BALANCE.skills.kilitTrap.detectionRange)) return true;
  const range = distance(viewer, target);
  const ownSmoke = state.smokeFields.some(smoke => smoke.kind === 'smoke' && smoke.ownerTeam === viewer.team && distance(viewer, smoke) <= smoke.radius);
  const enemySmoke = state.smokeFields.some(smoke => smoke.kind === 'smoke' && distance(target, smoke) <= smoke.radius);
  if (enemySmoke && !(viewer.hero === 'SIS' && ownSmoke && range <= BALANCE.skills.sisSmoke.silhouetteRange)) return false;
  const blackedOut = state.smokeFields.some(field => field.kind === 'blackout' && field.ownerTeam !== viewer.team && distance(viewer, field) <= field.radius);
  if (range > (viewer.blind > 0 ? BALANCE.player.blindedVision :
    blackedOut ? BALANCE.skills.sisBlackout.vision :
      ownSmoke && viewer.hero === 'SIS' ? BALANCE.skills.sisSmoke.silhouetteRange : BALANCE.player.vision)) return false;
  if (!hasLineOfSight(state, viewer, target, viewer)) return false;
  if (cellAt(target.x, target.y) === 'b' && range > BALANCE.player.bushRevealRadius && target.shotReveal <= 0) return false;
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
    if (cellAt(point.x, point.y) === '#' || wallAt(state, point)) return false;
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
  return corners.every(point => isWalkable(point.x, point.y) && !wallAt(state, point));
}

function movePlayer(state: MatchState, player: PlayerState, moveX: number, moveY: number, delta: number): void {
  if (player.rooted > 0) return;
  const length = Math.hypot(moveX, moveY);
  if (!length) return;
  const stats = BALANCE.heroes[player.hero];
  const scale = Math.min(1, length);
  const slowed = state.smokeFields.some(field => field.kind === 'toxic' && field.ownerTeam !== player.team && distance(player, field) <= field.radius);
  const speed = stats.speed * (player.ultimateTime > 0 ? BALANCE.skills.korUltimate.moveMultiplier : 1) *
    (slowed ? 1 - BALANCE.skills.sisToxic.slow : 1);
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

function hitTarget(state: MatchState, shooter: PlayerState, aim: Point): void {
  const stats = BALANCE.heroes[shooter.hero];
  const dx = aim.x - shooter.x;
  const dy = aim.y - shooter.y;
  const length = Math.hypot(dx, dy);
  if (!length) return;
  const end = { x: shooter.x + dx / length * stats.range, y: shooter.y + dy / length * stats.range };
  const targets = state.players
    .filter(target => target.alive && target.team !== shooter.team && distance(shooter, target) <= stats.range && hasLineOfSight(state, shooter, target, shooter))
    .map(target => {
      const t = Math.max(0, Math.min(1, ((target.x - shooter.x) * (end.x - shooter.x) + (target.y - shooter.y) * (end.y - shooter.y)) /
        (stats.range * stats.range)));
      const nearest = { x: shooter.x + (end.x - shooter.x) * t, y: shooter.y + (end.y - shooter.y) * t };
      return { target, t, miss: distance(nearest, target) };
    })
    .filter(hit => hit.miss <= BALANCE.player.radius && hit.t < 1 && hasLineOfSight(state, shooter, hit.target, shooter))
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
  const damage = Math.ceil(stats.damage * (precision ? BALANCE.player.precisionMultiplier : 1));
  applyDamage(state, hit.target, damage, shooter, precision);
}

export function applyDamage(state: MatchState, target: PlayerState, damage: number, source?: PlayerState, precision = false): void {
  if (!target.alive || damage <= 0) return;
  target.hp = Math.max(0, target.hp - damage);
  target.lastDamage = damage;
  target.lastHitPrecision = precision;
  target.damageFlash = BALANCE.feedback.damageFlashDuration;
  if (source) {
    source.hitConfirm = BALANCE.feedback.hitConfirmDuration;
    source.hitConfirmPrecision = precision;
  }
  if (target.hp > 0) return;
  target.alive = false;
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
  const goal = target && distance(player, target) < BALANCE.bot.engageRange
    ? target
    : (state.core.status === 'planted' && !isAttack(state, player.team)) ||
      (state.core.status === 'dropped' && isAttack(state, player.team))
      ? { x: state.core.x, y: state.core.y }
      : closestSite(player);
  const direct = distance(player, goal);
  let moveX = 0;
  let moveY = 0;
  if (direct > BALANCE.bot.arriveRange) {
    const step = pathStep(player, goal, (x, y) => isWalkable(x, y) && !wallAt(state, { x, y }));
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
      x: target.x + Math.sin(state.roundTime * BALANCE.bot.aimXFrequency + player.id.length) * BALANCE.bot.aimWobble,
      y: target.y + Math.cos(state.roundTime * BALANCE.bot.aimYFrequency + player.id.length) * BALANCE.bot.aimWobble,
    }
    : goal;
  return {
    moveX, moveY, aimX: aim.x, aimY: aim.y,
    fire: !!target && distance(player, target) <= BALANCE.heroes[player.hero].range,
    interact: direct < 1,
    skill1: !!target && player.skillCooldown === 0 && player.hero === 'KOR' && distance(player, target) > BALANCE.bot.korDashMinRange,
    skill2: !!target && player.skillCooldown2 === 0 && (player.hero === 'KOR' || player.hero === 'SIS'),
    ultimate: !!target && player.ultimateCharge >= BALANCE.ultimateCost[player.hero],
  };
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
  for (const player of state.players) {
    player.alive = true;
    player.hp = BALANCE.heroes[player.hero].hp;
    player.ammo = BALANCE.heroes[player.hero].magazine;
    player.reload = 0;
    player.plantProgress = 0;
    player.defuseProgress = 0;
    player.echoUsed = false;
    player.trapsPlaced = 0;
    player.smokeCharges = player.hero === 'SIS' ? 2 : 0;
    player.smokeRecharge = 0;
    player.revealTeam = undefined;
    player.revealed = 0;
    player.blind = 0;
    player.rooted = 0;
    player.ultimateTime = 0;
    player.hitConfirm = 0;
    player.hitConfirmPrecision = false;
    player.shotFlash = 0;
    player.ultimateCharge = Math.min(BALANCE.ultimateCost[player.hero], player.ultimateCharge + BALANCE.ultimate.roundStartCharge);
    const spawn = spawnFor(player.team === state.attackers, Number(player.id.at(-1)));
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
  if (state.phase === 'finished') return state;
  const human = state.players.find(player => player.human)!;
  if (input.echo && !human.alive && !human.echoUsed && state.phase === 'active') {
    const point = {
      x: Math.max(1, Math.min(MARKET_MAP[0]!.length - 2, input.echo.x)),
      y: Math.max(1, Math.min(MARKET_MAP.length - 2, input.echo.y)),
    };
    if (isWalkable(point.x, point.y)) {
      const marker: EchoMarker = { ownerTeam: human.team, ...point, warning: BALANCE.echo.warning, reveal: 0 };
      state.echoMarkers.push(marker);
      human.echoUsed = true;
    }
  }
  if (state.phase === 'active') {
    for (const player of state.players) {
      if (!player.human && !player.alive && !player.echoUsed &&
        state.players.some(teammate => teammate.alive && teammate.team === player.team)) {
        state.echoMarkers.push({ ownerTeam: player.team, x: player.x, y: player.y, warning: BALANCE.echo.warning, reveal: 0 });
        player.echoUsed = true;
      }
    }
  }
  if (state.phase === 'preparation') {
    state.phaseTime -= delta;
    for (const player of state.players) {
      if (!player.alive) continue;
      const action = player.human ? input : botInput(state, player);
      const home = spawnFor(player.team === state.attackers, 1);
      const before = { x: player.x, y: player.y };
      movePlayer(state, player, action.moveX, action.moveY, delta);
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
    state.roundTime = Math.max(0, state.roundTime - delta);
  }
  if (state.phase !== 'active') return state;

  state.smokeFields = state.smokeFields.filter(smoke => (smoke.duration -= delta) > 0);
  for (const marker of state.echoMarkers) {
    if (marker.warning > 0) {
      marker.warning = Math.max(0, marker.warning - delta);
      if (marker.warning === 0) marker.reveal = BALANCE.echo.reveal;
    } else marker.reveal = Math.max(0, marker.reveal - delta);
  }
  state.echoMarkers = state.echoMarkers.filter(marker => marker.warning > 0 || marker.reveal > 0);

  let defuserActive = false;
  for (const player of state.players) {
    player.blind = Math.max(0, player.blind - delta);
    player.rooted = Math.max(0, player.rooted - delta);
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
    } else if (field.kind === 'toxic') {
      field.damageRemainder = (field.damageRemainder ?? 0) + BALANCE.skills.sisToxic.damagePerSecond * delta;
      const damage = Math.floor(field.damageRemainder);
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

  const inputs = new Map<string, PlayerInput>();
  for (const player of state.players) {
    if (!player.alive) continue;
    const action = player.human ? input : botInput(state, player);
    inputs.set(player.id, action);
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
    movePlayer(state, player, action.moveX, action.moveY, delta);
    if (action.reload && player.reload === 0 && player.ammo < BALANCE.heroes[player.hero].magazine) {
      player.reload = BALANCE.heroes[player.hero].reload;
    }
    if (action.skill1 && player.skillCooldown === 0 && player.reload === 0) {
      if (player.hero === 'KOR') {
        const length = Math.hypot(action.aimX - player.x, action.aimY - player.y) || 1;
        const dash = { x: player.x + (action.aimX - player.x) / length * BALANCE.skills.korDash.distance, y: player.y + (action.aimY - player.y) / length * BALANCE.skills.korDash.distance };
        if (walkableCircle(state, dash.x, dash.y)) { player.x = dash.x; player.y = dash.y; player.skillCooldown = BALANCE.skills.korDash.cooldown; }
      } else if (player.hero === 'SIS' && player.smokeCharges > 0) {
        const smoke = { x: action.aimX, y: action.aimY };
        if (distance(player, smoke) <= BALANCE.skills.sisSmoke.range && hasLineOfSight(state, player, smoke, player)) {
          state.smokeFields.push({ ...smoke, kind: 'smoke', radius: BALANCE.skills.sisSmoke.radius, duration: BALANCE.skills.sisSmoke.duration, ownerTeam: player.team });
          player.smokeCharges--;
          player.smokeRecharge = player.smokeCharges < 2 ? BALANCE.skills.sisSmoke.cooldown : 0;
        }
      } else if (player.hero === 'KILIT' && player.trapsPlaced < BALANCE.skills.kilitTrap.limit && cellAt(action.aimX, action.aimY) !== '#') {
        const trap = { x: action.aimX, y: action.aimY };
        if (distance(player, trap) <= BALANCE.skills.kilitTrap.placementRange) {
          state.smokeFields.push({
            ...trap, kind: 'trap', radius: BALANCE.skills.kilitTrap.radius,
            duration: BALANCE.skills.kilitTrap.duration, ownerTeam: player.team,
          });
          player.trapsPlaced++;
          player.skillCooldown = BALANCE.skills.kilitTrap.cooldown;
        }
      }
    }
    if (action.skill2 && player.skillCooldown2 === 0 && player.reload === 0) {
      const center = { x: action.aimX, y: action.aimY };
      if (player.hero === 'KOR' && distance(player, center) <= BALANCE.skills.korFlash.range && hasLineOfSight(state, player, center, player)) {
        for (const target of state.players) {
          if (target.alive && target.team !== player.team && distance(target, center) <= BALANCE.skills.korFlash.radius && hasLineOfSight(state, center, target)) {
            target.blind = Math.max(target.blind, BALANCE.skills.korFlash.duration);
          }
        }
        player.skillCooldown2 = BALANCE.skills.korFlash.cooldown;
      } else if (player.hero === 'SIS' && distance(player, center) <= BALANCE.skills.sisToxic.range) {
        state.smokeFields.push({ ...center, kind: 'toxic', radius: BALANCE.skills.sisToxic.radius, duration: BALANCE.skills.sisToxic.duration, ownerTeam: player.team, damageRemainder: 0 });
        player.skillCooldown2 = BALANCE.skills.sisToxic.cooldown;
      } else if (player.hero === 'KILIT' && cellAt(center.x, center.y) !== '#') {
        const dx = center.x - player.x;
        const dy = center.y - player.y;
        const length = Math.hypot(dx, dy) || 1;
        if (length <= BALANCE.skills.kilitWall.range) {
          const perpendicularX = -dy / length * BALANCE.skills.kilitWall.length / 2;
          const perpendicularY = dx / length * BALANCE.skills.kilitWall.length / 2;
          state.smokeFields.push({
            ...center, kind: 'wall', radius: BALANCE.skills.kilitWall.thickness, duration: BALANCE.skills.kilitWall.duration, ownerTeam: player.team,
            endX: center.x + perpendicularX, endY: center.y + perpendicularY,
          });
          player.skillCooldown2 = BALANCE.skills.kilitWall.cooldown;
        }
      }
    }
    const ultimateInRange = player.hero !== 'SIS' ||
      distance(player, { x: action.aimX, y: action.aimY }) <= BALANCE.skills.sisBlackout.range;
    if (action.ultimate && ultimateInRange && player.ultimateCharge >= BALANCE.ultimateCost[player.hero] && player.reload === 0) {
      player.ultimateCharge -= BALANCE.ultimateCost[player.hero];
      if (player.hero === 'KOR') player.ultimateTime = BALANCE.skills.korUltimate.duration;
      else if (player.hero === 'SIS') {
        const center = { x: action.aimX, y: action.aimY };
        if (distance(player, center) <= BALANCE.skills.sisBlackout.range) {
          state.smokeFields.push({ ...center, kind: 'blackout', radius: BALANCE.skills.sisBlackout.radius, duration: BALANCE.skills.sisBlackout.duration, ownerTeam: player.team });
        }
      } else {
        state.smokeFields.push({
          x: player.x, y: player.y, kind: 'turret', radius: BALANCE.skills.kilitTurret.radius,
          duration: BALANCE.skills.kilitTurret.duration, ownerTeam: player.team, hp: BALANCE.skills.kilitTurret.hp,
        });
      }
    }
    if (action.fire && player.reload === 0 && player.fireCooldown === 0 && player.ammo > 0 && player.blind === 0) {
      player.ammo--;
      player.shotAngle = Math.atan2(action.aimY - player.y, action.aimX - player.x);
      player.fireCooldown = BALANCE.heroes[player.hero].fireInterval /
        (player.hero === 'KOR' && player.ultimateTime > 0 ? BALANCE.skills.korUltimate.fireRateMultiplier : 1);
      player.shotReveal = BALANCE.player.shotRevealDuration;
      player.shotFlash = BALANCE.feedback.muzzleFlashDuration;
      const weapon = BALANCE.heroes[player.hero];
      const pellets = 'pellets' in weapon ? weapon.pellets : 1;
      for (let shot = 0; shot < pellets; shot++) {
        const spread = pellets === 1 ? 0 : (shot - (pellets - 1) / 2) * BALANCE.skills.projectileSpreadRadians;
        const angle = Math.atan2(action.aimY - player.y, action.aimX - player.x) + spread;
        hitTarget(state, player, { x: player.x + Math.cos(angle) * weapon.range, y: player.y + Math.sin(angle) * weapon.range });
      }
    }
  }

  for (const player of state.players) {
    const action = inputs.get(player.id);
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
      if (isAttack(state, player.team) && action.interact && !movement && !firing && player.damageFlash === 0 && withinSite(player) &&
        (state.roundTime > 0 || player.plantProgress > 0)) player.plantProgress += delta;
      else player.plantProgress = 0;
      if (player.plantProgress >= BALANCE.round.plant - delta * 1e-4) {
        state.core = { status: 'planted', x: player.x, y: player.y, fuse: BALANCE.round.coreFuse, defuseProgress: 0 };
        player.ultimateCharge = Math.min(BALANCE.ultimateCost[player.hero], player.ultimateCharge + BALANCE.ultimate.plantCharge);
        player.plantProgress = 0;
      }
    }
    if (state.core.status === 'planted' && !isAttack(state, player.team) &&
      action.interact && !movement && !firing && player.damageFlash === 0 && distance(player, state.core) <= BALANCE.core.interactionRange) {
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
        defender.ultimateCharge = Math.min(
          BALANCE.ultimateCost[defender.hero], defender.ultimateCharge + BALANCE.ultimate.defuseCharge,
        );
      }
      finishRound(state, otherTeam(state.attackers));
      return state;
    }
  }
  if (state.core.status === 'planted') {
    state.core.fuse -= delta;
    if (state.core.fuse <= 0) { finishRound(state, state.attackers); return state; }
  }
  const living = (team: Team) => state.players.some(player => player.team === team && player.alive);
  if (!living('sun') && !living('moon')) { finishRound(state, state.core.status === 'planted' ? state.attackers : otherTeam(state.attackers)); return state; }
  if (!living(state.attackers) && state.core.status !== 'planted') { finishRound(state, otherTeam(state.attackers)); return state; }
  if (!living(otherTeam(state.attackers))) { finishRound(state, state.attackers); return state; }
  if (state.roundTime <= 0 && state.core.status !== 'planted') {
    const carrier = state.players.find(player => player.id === state.core.carrierId);
    if (!carrier?.plantProgress) finishRound(state, otherTeam(state.attackers));
  }
  return state;
}

export function createEchoMarker(team: Team, x: number, y: number): EchoMarker {
  return { ownerTeam: team, x, y, warning: BALANCE.echo.warning, reveal: 0 };
}
