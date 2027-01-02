import type { Hero, } from './balance';
import type { MapId, Point } from './map';

export type Team = 'sun' | 'moon';
export type BotDifficulty = 'easy' | 'normal' | 'hard';
export type CoreStatus = 'carried' | 'dropped' | 'planted';
export type MatchPhase = 'hero-select' | 'preparation' | 'active' | 'round-result' | 'finished';

export interface PlayerState {
  id: string;
  name: string;
  team: Team;
  hero: Hero;
  human: boolean;
  isBot: boolean;
  x: number;
  y: number;
  hp: number;
  alive: boolean;
  ammo: number;
  reload: number;
  fireCooldown: number;
  shotFlash: number;
  shotAngle: number;
  lastDamage: number;
  lastHitPrecision: boolean;
  hitConfirm: number;
  hitConfirmPrecision: boolean;
  plantProgress: number;
  defuseProgress: number;
  echoUsed: boolean;
  shotReveal: number;
  skillCooldown: number;
  skillCooldown2: number;
  damageFlash: number;
  blind: number;
  rooted: number;
  stunned: number;
  slowTime: number;
  slowMultiplier: number;
  speedTime: number;
  speedMultiplier: number;
  shieldHp: number;
  shieldTime: number;
  shieldAngle: number;
  weaponCharge: number;
  stationaryTime: number;
  shotsFired: number;
  skillCasts?: number;
  precisionHits?: number;
  matchDamageDealt: number;
  matchEliminations: number;
  matchObjectiveActions: number;
  matchEchoReveals: number;
  matchHealing: number;
  iceTrapsPlaced: number;
  ultimateUsedThisRound: boolean;
  reviveTargetId?: string;
  reviveProgress: number;
  reviveInterrupted: boolean;
  ultimateCharge: number;
  ultimateTime: number;
  trapsPlaced: number;
  smokeCharges: number;
  smokeRecharge: number;
  revealTeam?: Team;
  revealed: number;
}

export type FieldKind = 'smoke' | 'toxic' | 'blackout' | 'trap' | 'wall' | 'turret' | 'ice';

export interface EchoMarker {
  ownerTeam: Team;
  ownerId?: string;
  x: number;
  y: number;
  warning: number;
  reveal: number;
}

export interface SmokeField extends Point {
  kind: FieldKind;
  radius: number;
  duration: number;
  ownerTeam: Team;
  endX?: number;
  endY?: number;
  hp?: number;
  fireCooldown?: number;
  damageRemainder?: number;
  ownerId?: string;
}

export interface AbilityEffect extends Point {
  id: string;
  kind: 'circle' | 'line';
  mode: 'reveal' | 'blind' | 'damage-stun' | 'heal' | 'slow' | 'vortex' | 'storm' | 'ray';
  ownerId: string;
  ownerTeam: Team;
  radius: number;
  warning: number;
  duration: number;
  damage?: number;
  damagePerSecond?: number;
  healPerSecond?: number;
  statusDuration?: number;
  slowMultiplier?: number;
  width?: number;
  endX?: number;
  endY?: number;
  damageRemainder: number;
  triggered: boolean;
}

export interface MatchState {
  players: PlayerState[];
  mapId?: MapId;
  trainingMode?: 'tutorial' | 'range';
  phase: MatchPhase;
  botDifficulty: BotDifficulty;
  round: number;
  score: Record<Team, number>;
  attackers: Team;
  startingAttackers: Team;
  roundTime: number;
  phaseTime: number;
  roundWinner?: Team;
  winner?: Team;
  core: { status: CoreStatus; carrierId?: string; x: number; y: number; fuse: number; defuseProgress: number };
  echoMarkers: EchoMarker[];
  smokeFields: SmokeField[];
  abilityEffects: AbilityEffect[];
  notices: string[];
}

export interface PlayerInput {
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  fire?: boolean;
  reload?: boolean;
  interact?: boolean;
  skill1?: boolean;
  skill2?: boolean;
  ultimate?: boolean;
  skillCancel?: boolean;
  echo?: Point;
}
