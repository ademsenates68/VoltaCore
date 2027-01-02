import type { Hero } from './balance';
import type { MatchState, PlayerInput } from './model';

export const NETWORK_PROTOCOL_VERSION = 1;

export const NETWORK_RULES = {
  tickRate: 30,
  snapshotRate: 20,
  maxLagCompensationMs: 150,
  reconnectGraceMs: 20_000,
  afkTakeoverMs: 20_000,
  casualFillWaitMs: 20_000,
  maxPayloadBytes: 4096,
  maxMessagesPerSecond: 60,
  interpolationDelayMs: 100,
} as const;

export type ClientMessage =
  | { version: 1; type: 'identity.connect'; idToken: string; hero: Hero }
  | { version: 1; type: 'room.create'; hero: Hero }
  | { version: 1; type: 'room.join'; roomCode: string; hero: Hero }
  | { version: 1; type: 'queue.join'; hero: Hero }
  | { version: 1; type: 'party.queue'; partyId: string }
  | { version: 1; type: 'ranked.join'; hero: Hero }
  | { version: 1; type: 'ranked.party.queue'; partyId: string }
  | { version: 1; type: 'queue.leave' }
  | { version: 1; type: 'room.start' }
  | { version: 1; type: 'room.leave' }
  | { version: 1; type: 'hero.select'; hero: Hero }
  | { version: 1; type: 'hero.confirm' }
  | { version: 1; type: 'input'; sequence: number; clientTime: number; input: PlayerInput }
  | { version: 1; type: 'session.resume'; token: string };

export type ClientRequest = ClientMessage extends infer Message
  ? Message extends { version: 1 } ? Omit<Message, 'version'> : never
  : never;

export type LobbyMode = 'custom' | 'casual' | 'ranked';

export interface LobbyPlayer {
  id: string;
  name: string;
  hero: Hero;
  isBot: boolean;
  connected: boolean;
}

export type ServerMessage =
  | { version: 1; type: 'hello'; serverTime: number; tickRate: number; snapshotRate: number }
  | { version: 1; type: 'identity.ready'; nickname: string }
  | { version: 1; type: 'room.joined'; playerId: string; sessionToken: string; roomCode?: string; mode: LobbyMode; owner: boolean }
  | { version: 1; type: 'lobby.update'; mode: LobbyMode; roomCode?: string; owner: boolean; playerCount: number; roster: LobbyPlayer[]; waitMs: number }
  | { version: 1; type: 'match.start'; playerId: string; roomCode?: string; state: MatchState }
  | { version: 1; type: 'snapshot'; state: MatchState; ackSequence: number; serverTime: number }
  | { version: 1; type: 'session.resumed'; playerId: string; roomCode?: string; state?: MatchState }
  | { version: 1; type: 'error'; code: string; retryAfterMs?: number };
