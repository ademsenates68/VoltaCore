import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createGameServer, createPlayerSnapshot, type AuthoritativeGameServer } from '../server/game-server';
import { createMatch, tileVisible, visibleAbilityEffects } from '../src/shared/simulation';
import type { ServerMessage } from '../src/shared/network';

class TestPeer {
  readonly socket: WebSocket;
  readonly uid: string;
  private messages: ServerMessage[] = [];
  private readonly waiters: Array<{
    type: ServerMessage['type'];
    predicate: (message: ServerMessage) => boolean;
    resolve: (message: ServerMessage) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  constructor(url: string, uid: string) {
    this.uid = uid;
    this.socket = new WebSocket(url);
    this.socket.on('message', data => {
      const message = JSON.parse(data.toString()) as ServerMessage;
      const waiterIndex = this.waiters.findIndex(waiter =>
        waiter.type === message.type && waiter.predicate(message));
      if (waiterIndex >= 0) {
        const [waiter] = this.waiters.splice(waiterIndex, 1);
        clearTimeout(waiter!.timer);
        waiter!.resolve(message);
      } else this.messages.push(message);
    });
  }

  async ready(authenticate = true): Promise<void> {
    if (this.socket.readyState !== WebSocket.OPEN) {
      await new Promise<void>((resolve, reject) => {
        this.socket.once('open', resolve);
        this.socket.once('error', reject);
      });
    }
    await this.next('hello');
    if (authenticate) {
      this.send({ type: 'identity.connect', idToken: `test:${this.uid}`, hero: 'KOR' });
      await this.next('identity.ready');
    }
  }

  send(message: object): void {
    this.socket.send(JSON.stringify({ version: 1, ...message }));
  }

  next(type: ServerMessage['type'], predicate: (message: ServerMessage) => boolean = () => true): Promise<ServerMessage> {
    const index = this.messages.findIndex(message => message.type === type && predicate(message));
    if (index >= 0) return Promise.resolve(this.messages.splice(index, 1)[0]!);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = this.waiters.findIndex(waiter => waiter.resolve === resolve);
        if (index >= 0) this.waiters.splice(index, 1);
        const recent = this.messages.slice(-5).map(message =>
          message.type === 'snapshot' ? `${message.type}:${message.state.phase}` : message.type).join(', ');
        reject(new Error(`timed out waiting for ${type}; recent messages: ${recent || 'none'}`));
      }, 3000);
      this.waiters.push({ type, predicate, resolve, timer });
    });
  }

  close(): Promise<void> {
    if (this.socket.readyState === WebSocket.CLOSED) return Promise.resolve();
    return new Promise(resolve => {
      this.socket.once('close', () => resolve());
      this.socket.close();
    });
  }

  has(type: ServerMessage['type']): boolean {
    return this.messages.some(message => message.type === type);
  }
}

let server: AuthoritativeGameServer;
let url: string;
let clock: number;
let peers: TestPeer[];
let peerSequence: number;
let partyRecords: Map<string, {
  id: string;
  leaderUid: string;
  memberUids: string[];
  progression?: Array<{ uid: string; accountLevel: number; rankTierIndex: number }>;
}>;

async function connectPeer(uid = `test-user-${++peerSequence}`): Promise<TestPeer> {
  const peer = new TestPeer(url, uid);
  peers.push(peer);
  await peer.ready();
  return peer;
}

beforeEach(async () => {
  clock = Date.now();
  peers = [];
  peerSequence = 0;
  partyRecords = new Map();
  server = createGameServer({
    host: '127.0.0.1', port: 0, autoTick: false, now: () => clock,
    lobbyWaitMs: 100, reconnectGraceMs: 1000, afkTakeoverMs: 1000,
    authenticateOnlineUser: async idToken => {
      if (!idToken.startsWith('test:')) return undefined;
      const uid = idToken.slice(5);
      const ranked = /^ranked-(\d+)-(\d+)(?:-|$)/.exec(uid);
      return {
        uid,
        nickname: uid,
        accountLevel: ranked ? Number(ranked[1]) : 1,
        rankTierIndex: ranked ? Number(ranked[2]) : 0,
        rankedCooldownUntil: uid.includes('cooldown') ? clock + 60_000 : undefined,
      };
    },
    loadParty: async partyId => partyRecords.get(partyId),
    persistHistory: async () => {},
  });
  const address = await server.listen();
  url = `ws://127.0.0.1:${address.port}/ws`;
});

afterEach(async () => {
  await Promise.all(peers.map(peer => peer.close()));
  await server.close();
});

describe('authoritative online play', () => {
  it('creates a real two-client room and rejects malformed, replayed, and gapped inputs', async () => {
    const owner = await connectPeer();
    const guest = await connectPeer();
    owner.send({ type: 'room.create', hero: 'KOR' });
    const ownerJoined = await owner.next('room.joined') as Extract<ServerMessage, { type: 'room.joined' }>;
    expect(ownerJoined.roomCode).toMatch(/^\d{6}$/);
    const roomCode = ownerJoined.roomCode;
    if (!roomCode) throw new Error('custom room did not return its code');
    guest.send({ type: 'room.join', hero: 'SIS', roomCode });
    const guestJoined = await guest.next('room.joined') as Extract<ServerMessage, { type: 'room.joined' }>;
    expect(guestJoined.sessionToken).toBeTruthy();

    owner.send({ type: 'room.start' });
    const [ownerStart, guestStart] = await Promise.all([
      owner.next('match.start') as Promise<Extract<ServerMessage, { type: 'match.start' }>>,
      guest.next('match.start') as Promise<Extract<ServerMessage, { type: 'match.start' }>>,
    ]);
    const ownerTeam = ownerStart.state.players.find(player => player.id === ownerStart.playerId)!.team;
    expect(ownerStart.state.players.filter(player => player.team === ownerTeam && player.isBot)).toHaveLength(2);
    expect(ownerStart.state.players.find(player => player.id === ownerStart.playerId)?.isBot).toBe(false);
    expect(guestStart.state.players.find(player => player.id === guestStart.playerId)?.isBot).toBe(false);

    owner.send({
      type: 'input', sequence: 1, clientTime: clock,
      input: { moveX: 0, moveY: 0, aimX: 10, aimY: 10, teleport: { x: 999, y: 999 } },
    });
    expect((await owner.next('error') as Extract<ServerMessage, { type: 'error' }>).code).toBe('invalid_message');
    const inputStartedAt = clock;
    await new Promise(resolve => setTimeout(resolve, 400));
    clock += 400;
    owner.send({
      type: 'input', sequence: 1, clientTime: inputStartedAt,
      input: { moveX: 1, moveY: 0, aimX: 10, aimY: 10, fire: true },
    });
    owner.send({
      type: 'input', sequence: 1, clientTime: clock,
      input: { moveX: 0, moveY: 0, aimX: 10, aimY: 10 },
    });
    expect((await owner.next('error') as Extract<ServerMessage, { type: 'error' }>).code).toBe('replayed_sequence');
    owner.send({
      type: 'input', sequence: 3, clientTime: clock,
      input: { moveX: 0, moveY: 0, aimX: 10, aimY: 10 },
    });
    expect((await owner.next('error') as Extract<ServerMessage, { type: 'error' }>).code).toBe('sequence_gap');
    for (let index = 0; index < 60; index++) server.advanceForTest();
    expect(server.metrics.lastRewindMs).toBe(150);
    expect(server.metrics.tickCount).toBe(60);
    expect(server.metrics.snapshotCount).toBe(40);
    owner.send({
      type: 'input', sequence: 2, clientTime: clock - 5001,
      input: { moveX: 0, moveY: 0, aimX: 10, aimY: 10 },
    });
    expect((await owner.next('error') as Extract<ServerMessage, { type: 'error' }>).code).toBe('stale_input');
  });

  it('fills the casual queue with explicitly labeled bots after its wait', async () => {
    const peer = await connectPeer();
    peer.send({ type: 'queue.join', hero: 'KOR' });
    await peer.next('room.joined');
    clock += 101;
    server.advanceForTest();
    await peer.next('match.start');
    const lobby = await peer.next('lobby.update', message =>
      message.type === 'lobby.update' && message.mode === 'casual' && message.roster.length === 6);
    expect(lobby.type).toBe('lobby.update');
    if (lobby.type !== 'lobby.update') throw new Error('expected lobby state');
    expect(lobby.roster.filter(player => player.isBot)).toHaveLength(5);
    expect(lobby.roster.filter(player => player.isBot).every(player => player.name.endsWith('BOT'))).toBe(true);
  });

  it('rejects ranked queue entry below account level 5', async () => {
    const peer = await connectPeer();
    peer.send({ type: 'ranked.join', hero: 'KOR' });
    expect((await peer.next('error') as Extract<ServerMessage, { type: 'error' }>).code)
      .toBe('ranked_level_required');
    expect(peer.has('match.start')).toBe(false);
  });

  it('rejects ranked queue entry during abandonment cooldown and reports remaining time', async () => {
    const peer = await connectPeer('ranked-5-0-cooldown');
    peer.send({ type: 'ranked.join', hero: 'KOR' });
    const error = await peer.next('error') as Extract<ServerMessage, { type: 'error' }>;
    expect(error).toMatchObject({ code: 'ranked_cooldown', retryAfterMs: 60_000 });
    expect(peer.has('room.joined')).toBe(false);
  });

  it('keeps six humans waiting when their rank spread exceeds two tiers', async () => {
    const peers = await Promise.all([
      connectPeer('ranked-5-0-a'), connectPeer('ranked-5-0-b'), connectPeer('ranked-5-0-c'),
      connectPeer('ranked-5-3-a'), connectPeer('ranked-5-3-b'), connectPeer('ranked-5-3-c'),
    ]);
    peers.forEach(peer => peer.send({ type: 'ranked.join', hero: 'KOR' }));
    await Promise.all(peers.map(peer => peer.next('room.joined')));
    clock += 9000;
    for (let index = 0; index < 10; index++) server.advanceForTest();
    const statuses = await Promise.all(peers.map(peer => peer.next('lobby.update', message =>
      message.type === 'lobby.update' && message.mode === 'ranked' && message.playerCount === 6 && message.waitMs >= 9000)));
    expect(statuses.every(status => status.type === 'lobby.update' && status.waitMs >= 9000)).toBe(true);
    expect(peers.some(peer => peer.has('match.start'))).toBe(false);
  });

  it('starts ranked only with six real players within the rank limit', async () => {
    const peers = await Promise.all([
      connectPeer('ranked-5-1-a'), connectPeer('ranked-5-1-b'), connectPeer('ranked-5-1-c'),
      connectPeer('ranked-5-3-a'), connectPeer('ranked-5-3-b'), connectPeer('ranked-5-3-c'),
    ]);
    peers.forEach(peer => peer.send({ type: 'ranked.join', hero: 'KOR' }));
    await Promise.all(peers.map(peer => peer.next('room.joined')));
    await Promise.all(peers.map(peer => peer.next('match.start')));
    const lobbies = await Promise.all(peers.map(peer => peer.next('lobby.update', message =>
      message.type === 'lobby.update' && message.mode === 'ranked' && message.playerCount === 6)));
    expect(lobbies.every(lobby => lobby.type === 'lobby.update' &&
      lobby.roster.length === 6 && lobby.roster.every(player => !player.isBot))).toBe(true);
  });

  it('rejects a ranked party whose members exceed the rank difference limit', async () => {
    const leader = await connectPeer('ranked-5-0');
    const friend = await connectPeer('ranked-5-3');
    partyRecords.set('ranked-party', {
      id: 'ranked-party',
      leaderUid: leader.uid,
      memberUids: [leader.uid, friend.uid],
      progression: [
        { uid: leader.uid, accountLevel: 5, rankTierIndex: 0 },
        { uid: friend.uid, accountLevel: 5, rankTierIndex: 3 },
      ],
    });
    leader.send({ type: 'ranked.party.queue', partyId: 'ranked-party' });
    expect((await leader.next('error') as Extract<ServerMessage, { type: 'error' }>).code)
      .toBe('ranked_party_rank_gap');
  });

  it('reclaims a disconnected slot within the grace period and takes over on idle AFK', async () => {
    const owner = await connectPeer();
    const guest = await connectPeer();
    owner.send({ type: 'room.create', hero: 'KOR' });
    const ownerJoined = await owner.next('room.joined') as Extract<ServerMessage, { type: 'room.joined' }>;
    guest.send({ type: 'room.join', hero: 'SIS', roomCode: ownerJoined.roomCode });
    const guestJoined = await guest.next('room.joined') as Extract<ServerMessage, { type: 'room.joined' }>;
    owner.send({ type: 'room.start' });
    const [ownerStart, guestStart] = await Promise.all([
      owner.next('match.start') as Promise<Extract<ServerMessage, { type: 'match.start' }>>,
      guest.next('match.start') as Promise<Extract<ServerMessage, { type: 'match.start' }>>,
    ]);

    await guest.close();
    const resumed = new TestPeer(url, guest.uid);
    peers.push(resumed);
    await resumed.ready();
    resumed.send({ type: 'session.resume', token: guestJoined.sessionToken });
    const resumeMessage = await resumed.next('session.resumed') as Extract<ServerMessage, { type: 'session.resumed' }>;
    expect(resumeMessage.playerId).toBe(guestStart.playerId);
    expect(resumeMessage.state?.players.find(player => player.id === guestStart.playerId)?.isBot).toBe(false);

    owner.send({ type: 'hero.confirm' });
    resumed.send({ type: 'hero.confirm' });
    await resumed.next('snapshot', message => message.type === 'snapshot' && message.state.phase === 'preparation');
    const initial = guestStart.state.players.find(player => player.id === guestStart.playerId)!;
    for (let index = 0; index < 200; index++) {
      clock += 34;
      server.advanceForTest();
    }
    await resumed.next('snapshot', message =>
      message.type === 'snapshot' && message.state.phase === 'active');
    resumed.send({
      type: 'input', sequence: 1, clientTime: clock,
      input: { moveX: 0, moveY: 0, aimX: initial.x, aimY: initial.y },
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    server.advanceForTest();
    server.advanceForTest();
    await resumed.next('snapshot', message => message.type === 'snapshot' && message.ackSequence >= 1);
    clock += 1001;
    server.advanceForTest();
    server.advanceForTest();
    const afkSnapshot = await resumed.next('snapshot', message =>
      message.type === 'snapshot' &&
      message.state.players.find(player => player.id === guestStart.playerId)?.isBot === true);
    expect(afkSnapshot.type).toBe('snapshot');
    expect(ownerStart.playerId).not.toBe(guestStart.playerId);
  });

  it('rejects unauthenticated room actions', async () => {
    const peer = new TestPeer(url, 'unauthenticated-user');
    peers.push(peer);
    await peer.ready(false);
    peer.send({ type: 'room.create', hero: 'KOR' });
    expect((await peer.next('error') as Extract<ServerMessage, { type: 'error' }>).code).toBe('not_authenticated');
  });

  it('queues a verified party together on one team', async () => {
    const leader = await connectPeer();
    const friend = await connectPeer();
    partyRecords.set('party-123', {
      id: 'party-123', leaderUid: leader.uid, memberUids: [leader.uid, friend.uid],
    });
    leader.send({ type: 'party.queue', partyId: 'party-123' });
    const joined = await Promise.all([
      leader.next('room.joined') as Promise<Extract<ServerMessage, { type: 'room.joined' }>>,
      friend.next('room.joined') as Promise<Extract<ServerMessage, { type: 'room.joined' }>>,
    ]);
    expect(joined).toHaveLength(2);
    clock += 101;
    server.advanceForTest();
    const [leaderStart, friendStart] = await Promise.all([
      leader.next('match.start') as Promise<Extract<ServerMessage, { type: 'match.start' }>>,
      friend.next('match.start') as Promise<Extract<ServerMessage, { type: 'match.start' }>>,
    ]);
    const leaderTeam = leaderStart.state.players.find(player => player.id === leaderStart.playerId)!.team;
    const friendTeam = friendStart.state.players.find(player => player.id === friendStart.playerId)!.team;
    expect(friendTeam).toBe(leaderTeam);
  });
});

it('filters hidden carriers and rays whose endpoint is outside team visibility', () => {
  const state = createMatch('KOR', 15);
  const viewer = state.players[0]!;
  const enemy = state.players.find(player => player.team !== viewer.team)!;
  for (const player of state.players) {
    player.x = player.team === viewer.team ? 2 : 30;
    player.y = player.team === viewer.team ? 2 : 19;
  }
  state.core = {
    status: 'carried', carrierId: enemy.id, x: enemy.x, y: enemy.y,
    fuse: 0, defuseProgress: 0,
  };
  state.abilityEffects.push({
    id: 'hidden-ray', x: viewer.x, y: viewer.y, endX: enemy.x, endY: enemy.y,
    kind: 'line', mode: 'ray', ownerId: enemy.id, ownerTeam: enemy.team,
    radius: 0.14, warning: 0, duration: 0.1, damage: 20, damageRemainder: 0, triggered: false,
  });

  const snapshot = createPlayerSnapshot(state, viewer.id)!;
  expect(snapshot.players.some(player => player.id === enemy.id)).toBe(false);
  expect(snapshot.core).toMatchObject({ status: 'carried', x: -1, y: -1 });
  expect(snapshot.core.carrierId).toBeUndefined();
  const visibleRays = visibleAbilityEffects(state, viewer.team).filter(effect => effect.id === 'hidden-ray');
  expect(visibleRays.every(effect => effect.endX !== enemy.x || effect.endY !== enemy.y)).toBe(true);
  expect(visibleRays.every(effect => effect.endX === undefined ||
    tileVisible(state, viewer.team, { x: effect.endX, y: effect.endY! }))).toBe(true);
  expect(snapshot.abilityEffects).not.toContainEqual(expect.objectContaining({
    id: 'hidden-ray', endX: enemy.x, endY: enemy.y,
  }));
});
