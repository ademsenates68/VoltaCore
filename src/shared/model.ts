import type { Hero, } from './balance';
import type { Point } from './map';

export type Team = 'sun' | 'moon';
export type CoreStatus = 'carried' | 'dropped' | 'planted';
export type MatchPhase = 'preparation' | 'active' | 'round-result' | 'finished';

export interface PlayerState {
  id: string;
  name: string;
  team: Team;
  hero: Hero;
  human: boolean;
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
  ultimateCharge: number;
  ultimateTime: number;
  trapsPlaced: number;
  smokeCharges: number;
  smokeRecharge: number;
  revealTeam?: Team;
  revealed: number;
}

export type FieldKind = 'smoke' | 'toxic' | 'blackout' | 'trap' | 'wall' | 'turret';

export interface EchoMarker {
  ownerTeam: Team;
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
}

export interface MatchState {
  players: PlayerState[];
  phase: MatchPhase;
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
  echo?: Point;
}
