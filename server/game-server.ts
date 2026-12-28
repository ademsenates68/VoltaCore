import { randomInt, randomBytes } from 'node:crypto';
import { createServer, type Server as HttpServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import {
  WebSocket,
  WebSocketServer,
  type RawData,
} from 'ws';
import { BALANCE, type Hero } from '../src/shared/balance';
import { MARKET_MAP, type Point } from '../src/shared/map';
import {
  NETWORK_PROTOCOL_VERSION,
  NETWORK_RULES,
  type ClientMessage,
  type LobbyMode,
  type LobbyPlayer,
  type ServerMessage,
} from '../src/shared/network';
import type { MatchState, PlayerInput, PlayerState, Team } from '../src/shared/model';
import {
  configurePlayerHero,
  confirmHeroSelection,
  createMatch,
  selectHeroForPlayer,
  tickGameWithInputs,
  tileVisible,
  visibleAbilityEffects,
  visibleEffects,
  visibleEnemies,
} from '../src/shared/simulation';

interface GameServerOptions {
  host?: string;
  port?: number;
  autoTick?: boolean;
  lobbyWaitMs?: number;
  reconnectGraceMs?: number;
  afkTakeoverMs?: number;
  now?: () => number;
}

interface Member {
  id: string;
  token: string;
  name: string;
  hero: Hero;
  socket?: WebSocket;
  room?: Room;
  playerId?: string;
  input: PlayerInput;
  sequence: number;
  appliedSequence: number;
  lastInputAt: number;
  lastClientTime: number;
  connectedAt: number;
  disconnectedAt?: number;
  afk: boolean;
  expired: boolean;
  confirmed: boolean;
  rateSamples: number[];
}

interface PositionFrame {
  at: number;
  positions: Map<string, Point>;
}

interface Room {
  id: string;
  mode: LobbyMode;
  code?: string;
  ownerId: string;
  members: Member[];
  createdAt: number;
  state?: MatchState;
  history: PositionFrame[];
  snapshotAccumulator: number;
  seed: number;
}

interface QueueState {
  members: Member[];
  startedAt?: number;
}

const fixedDelta = 1 / NETWORK_RULES.tickRate;
const maxAimX = MARKET_MAP[0]!.length;
const maxAimY = MARKET_MAP.length;
const HERO_KEYS = Object.keys(BALANCE.heroes) as Hero[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key));
}

function validHero(value: unknown): value is Hero {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BALANCE.heroes, value);
}

function validText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function validPoint(value: unknown): value is Point {
  return isRecord(value) && hasOnlyKeys(value, ['x', 'y']) &&
    typeof value.x === 'number' && Number.isFinite(value.x) &&
    typeof value.y === 'number' && Number.isFinite(value.y) &&
    value.x >= 0 && value.x <= maxAimX && value.y >= 0 && value.y <= maxAimY;
}

function validInput(value: unknown): value is PlayerInput {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'moveX', 'moveY', 'aimX', 'aimY', 'fire', 'reload', 'interact',
    'skill1', 'skill2', 'ultimate', 'skillCancel', 'echo',
  ])) return false;
  if (typeof value.moveX !== 'number' || !Number.isFinite(value.moveX) || Math.abs(value.moveX) > 1 ||
    typeof value.moveY !== 'number' || !Number.isFinite(value.moveY) || Math.abs(value.moveY) > 1 ||
    typeof value.aimX !== 'number' || !Number.isFinite(value.aimX) || value.aimX < 0 || value.aimX > maxAimX ||
    typeof value.aimY !== 'number' || !Number.isFinite(value.aimY) || value.aimY < 0 || value.aimY > maxAimY) return false;
  for (const key of ['fire', 'reload', 'interact', 'skill1', 'skill2', 'ultimate', 'skillCancel']) {
    if (value[key] !== undefined && typeof value[key] !== 'boolean') return false;
  }
  return value.echo === undefined || validPoint(value.echo);
}

function parseClientMessage(value: unknown): ClientMessage | undefined {
  if (!isRecord(value) || value.version !== NETWORK_PROTOCOL_VERSION || typeof value.type !== 'string') return undefined;
  switch (value.type) {
    case 'room.create':
      return hasOnlyKeys(value, ['version', 'type', 'name', 'hero']) && validText(value.name, 48) && validHero(value.hero)
        ? value as ClientMessage : undefined;
    case 'room.join':
      return hasOnlyKeys(value, ['version', 'type', 'roomCode', 'name', 'hero']) &&
        typeof value.roomCode === 'string' && /^\d{6}$/.test(value.roomCode) &&
        validText(value.name, 48) && validHero(value.hero) ? value as ClientMessage : undefined;
    case 'queue.join':
      return hasOnlyKeys(value, ['version', 'type', 'name', 'hero']) && validText(value.name, 48) && validHero(value.hero)
        ? value as ClientMessage : undefined;
    case 'queue.leave':
    case 'room.start':
    case 'room.leave':
    case 'hero.confirm':
      return hasOnlyKeys(value, ['version', 'type']) ? value as ClientMessage : undefined;
    case 'hero.select':
      return hasOnlyKeys(value, ['version', 'type', 'hero']) && validHero(value.hero) ? value as ClientMessage : undefined;
    case 'input':
      return hasOnlyKeys(value, ['version', 'type', 'sequence', 'clientTime', 'input']) &&
        Number.isSafeInteger(value.sequence) && (value.sequence as number) > 0 &&
        typeof value.clientTime === 'number' && Number.isFinite(value.clientTime) &&
        validInput(value.input) ? value as ClientMessage : undefined;
    case 'session.resume':
      return hasOnlyKeys(value, ['version', 'type', 'token']) && validText(value.token, 128)
        ? value as ClientMessage : undefined;
    default:
      return undefined;
  }
}

function plainName(name: string): string {
  const cleaned = name.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 16);
  return cleaned || 'Player';
}

function idleInput(player: PlayerState): PlayerInput {
  return { moveX: 0, moveY: 0, aimX: player.x, aimY: player.y };
}

export function createPlayerSnapshot(state: MatchState, playerId: string): MatchState | undefined {
  const viewer = state.players.find(player => player.id === playerId);
  if (!viewer) return undefined;
  const visible = new Set(visibleEnemies(state, viewer.team).map(player => player.id));
  const players = state.players
    .filter(player => player.team === viewer.team || visible.has(player.id))
    .map(player => ({ ...player, human: player.id === playerId }));
  const carrier = state.players.find(player => player.id === state.core.carrierId);
  const coreKnown = state.core.status === 'planted' ||
    state.core.status === 'carried' && (carrier?.team === viewer.team || carrier !== undefined && visible.has(carrier.id)) ||
    state.core.status === 'dropped' && viewer.team === state.attackers && tileVisible(state, viewer.team, state.core);
  const core = coreKnown ? { ...state.core } : { ...state.core, carrierId: undefined, x: -1, y: -1 };
  return {
    ...state,
    players,
    core,
    echoMarkers: state.echoMarkers.filter(marker =>
      marker.ownerTeam === viewer.team || tileVisible(state, viewer.team, marker)),
    smokeFields: visibleEffects(state, viewer.team),
    abilityEffects: visibleAbilityEffects(state, viewer.team),
  };
}

export class AuthoritativeGameServer {
  private readonly options: Required<GameServerOptions>;
  private readonly rooms = new Map<string, Room>();
  private readonly tokens = new Map<string, Member>();
  private readonly sockets = new Set<WebSocket>();
  private readonly socketRateSamples = new Map<WebSocket, number[]>();
  private readonly joinAttempts = new Map<string, number[]>();
  private readonly queue: QueueState = { members: [] };
  private httpServer?: HttpServer;
  private wsServer?: WebSocketServer;
  private loop?: ReturnType<typeof setInterval>;
  private lastPulse = performance.now();
  private accumulator = 0;
  private lobbyPulse = 0;
  private snapshotCount = 0;
  private tickCount = 0;
  private lastRewindMs = 0;

  constructor(options: GameServerOptions = {}) {
    this.options = {
      host: options.host ?? process.env.HOST ?? '0.0.0.0',
      port: options.port ?? Number(process.env.PORT ?? 8787),
      autoTick: options.autoTick ?? true,
      lobbyWaitMs: options.lobbyWaitMs ?? NETWORK_RULES.casualFillWaitMs,
      reconnectGraceMs: options.reconnectGraceMs ?? NETWORK_RULES.reconnectGraceMs,
      afkTakeoverMs: options.afkTakeoverMs ?? NETWORK_RULES.afkTakeoverMs,
      now: options.now ?? Date.now,
    };
  }

  async listen(): Promise<{ host: string; port: number }> {
    if (this.httpServer) throw new Error('server_already_listening');
    this.httpServer = createServer((request, response) => {
      if (request.method === 'GET' && request.url === '/healthz') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({
          ok: true,
          protocol: NETWORK_PROTOCOL_VERSION,
          rooms: this.rooms.size,
          connectedPlayers: this.sockets.size,
        }));
        return;
      }
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end('{"error":"not_found"}');
    });
    this.wsServer = new WebSocketServer({
      noServer: true,
      maxPayload: NETWORK_RULES.maxPayloadBytes,
      perMessageDeflate: false,
    });
    this.httpServer.on('upgrade', (request, socket, head) => {
      if (request.url !== '/ws' || !this.originAllowed(request.headers.origin, request.headers.host)) {
        socket.destroy();
        return;
      }
      this.wsServer!.handleUpgrade(request, socket, head, webSocket => {
        this.wsServer!.emit('connection', webSocket, request);
      });
    });
    this.wsServer.on('connection', (socket, request) => {
      this.sockets.add(socket);
      this.socketRateSamples.set(socket, []);
      socket.send(JSON.stringify({
        version: NETWORK_PROTOCOL_VERSION,
        type: 'hello',
        serverTime: this.options.now(),
        tickRate: NETWORK_RULES.tickRate,
        snapshotRate: NETWORK_RULES.snapshotRate,
      } satisfies ServerMessage));
      socket.on('message', (data, isBinary) => this.onMessage(socket, request.socket.remoteAddress ?? 'unknown', data, isBinary));
      socket.on('close', () => this.onClose(socket));
      socket.on('error', () => this.onClose(socket));
    });
    await new Promise<void>((resolve, reject) => {
      this.httpServer!.once('error', reject);
      this.httpServer!.listen(this.options.port, this.options.host, () => resolve());
    });
    if (this.options.autoTick) {
      this.lastPulse = performance.now();
      this.loop = setInterval(() => this.pulse(), 5);
      this.loop.unref();
    }
    const address = this.httpServer.address();
    if (!address || typeof address === 'string') throw new Error('server_address_unavailable');
    return { host: this.options.host, port: address.port };
  }

  async close(): Promise<void> {
    if (this.loop) clearInterval(this.loop);
    this.loop = undefined;
    for (const socket of this.sockets) socket.terminate();
    this.sockets.clear();
    await new Promise<void>(resolve => {
      if (!this.httpServer) { resolve(); return; }
      this.wsServer?.close();
      this.httpServer.close(() => resolve());
    });
    this.httpServer = undefined;
    this.wsServer = undefined;
  }

  get metrics(): Readonly<{ tickCount: number; snapshotCount: number; lastRewindMs: number }> {
    return { tickCount: this.tickCount, snapshotCount: this.snapshotCount, lastRewindMs: this.lastRewindMs };
  }

  advanceForTest(): void {
    this.step();
    this.updateLobbies();
  }

  private originAllowed(origin: string | undefined, hostHeader: string | undefined): boolean {
    if (!origin) return true;
    try {
      const originHost = new URL(origin).hostname.toLowerCase();
      const requestHost = new URL(`http://${hostHeader ?? ''}`).hostname.toLowerCase();
      return originHost === requestHost;
    } catch {
      return false;
    }
  }

  private send(socket: WebSocket | undefined, message: ServerMessage): void {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  private error(socket: WebSocket, code: string): void {
    this.send(socket, { version: NETWORK_PROTOCOL_VERSION, type: 'error', code });
  }

  private onMessage(socket: WebSocket, ip: string, data: RawData, isBinary: boolean): void {
    const now = this.options.now();
    const samples = (this.socketRateSamples.get(socket) ?? []).filter(at => now - at < 1000);
    if (samples.length >= NETWORK_RULES.maxMessagesPerSecond) {
      this.socketRateSamples.set(socket, samples);
      this.error(socket, 'rate_limited');
      return;
    }
    samples.push(now);
    this.socketRateSamples.set(socket, samples);
    const payload = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data);
    if (isBinary || payload.byteLength > NETWORK_RULES.maxPayloadBytes) {
      this.error(socket, 'invalid_message');
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(payload.toString('utf8'));
    } catch {
      this.error(socket, 'invalid_message');
      return;
    }
    const message = parseClientMessage(raw);
    if (!message) {
      this.error(socket, 'invalid_message');
      return;
    }
    if (['room.create', 'room.join', 'queue.join'].includes(message.type) && !this.allowJoinAttempt(ip)) {
      this.error(socket, 'rate_limited');
      return;
    }
    if (message.type === 'session.resume') {
      this.resume(socket, message.token);
      return;
    }
    const member = this.memberForSocket(socket);
    if (message.type === 'room.create') {
      if (member) { this.error(socket, 'already_joined'); return; }
      this.createRoom(socket, message);
    } else if (message.type === 'room.join') {
      if (member) { this.error(socket, 'already_joined'); return; }
      this.joinRoom(socket, message);
    } else if (message.type === 'queue.join') {
      if (member) { this.error(socket, 'already_joined'); return; }
      this.joinQueue(socket, message);
    } else if (message.type === 'queue.leave') {
      if (member && !member.room) this.removeMember(member);
      else this.error(socket, 'not_in_queue');
    } else if (message.type === 'room.start') {
      if (!member?.room || member.room.mode !== 'custom' || member.room.ownerId !== member.id) {
        this.error(socket, 'not_room_owner');
      } else if (member.room.members.length < 2) {
        this.error(socket, 'need_two_players');
      } else this.startRoom(member.room);
    } else if (message.type === 'room.leave') {
      if (member) this.removeMember(member);
      else this.error(socket, 'not_in_room');
    } else if (message.type === 'hero.select') {
      if (!member?.room?.state || !member.playerId ||
        !selectHeroForPlayer(member.room.state, member.playerId, message.hero)) {
        this.error(socket, 'hero_unavailable');
      } else this.broadcastSnapshots(member.room);
    } else if (message.type === 'hero.confirm') {
      if (!member?.room?.state || member.room.state.phase !== 'hero-select') {
        this.error(socket, 'hero_select_closed');
        return;
      }
      member.confirmed = true;
      if (member.room.members.filter(entry => !entry.expired).every(entry => entry.confirmed)) {
        confirmHeroSelection(member.room.state);
      }
      this.broadcastSnapshots(member.room);
    } else if (message.type === 'input') {
      if (member) this.acceptInput(member, message);
      else this.error(socket, 'match_required');
    }
  }

  private allowJoinAttempt(ip: string): boolean {
    const now = this.options.now();
    const attempts = (this.joinAttempts.get(ip) ?? []).filter(at => now - at < 60_000);
    if (attempts.length >= 10) {
      this.joinAttempts.set(ip, attempts);
      return false;
    }
    attempts.push(now);
    this.joinAttempts.set(ip, attempts);
    return true;
  }

  private memberForSocket(socket: WebSocket): Member | undefined {
    for (const member of this.tokens.values()) if (member.socket === socket) return member;
    return undefined;
  }

  private createMember(socket: WebSocket, name: string, hero: Hero): Member {
    const now = this.options.now();
    const member: Member = {
      id: randomBytes(12).toString('hex'),
      token: randomBytes(32).toString('base64url'),
      name: plainName(name),
      hero,
      socket,
      input: { moveX: 0, moveY: 0, aimX: 15.5, aimY: 10.5 },
      sequence: 0,
      appliedSequence: 0,
      lastInputAt: now,
      lastClientTime: now,
      connectedAt: now,
      afk: false,
      expired: false,
      confirmed: false,
      rateSamples: [],
    };
    this.tokens.set(member.token, member);
    return member;
  }

  private roomCode(): string {
    let code = '';
    do { code = randomInt(100_000, 1_000_000).toString(); }
    while ([...this.rooms.values()].some(room => room.code === code));
    return code;
  }

  private createRoom(socket: WebSocket, message: Extract<ClientMessage, { type: 'room.create' }>): void {
    const member = this.createMember(socket, message.name, message.hero);
    const room: Room = {
      id: randomBytes(12).toString('hex'),
      mode: 'custom',
      code: this.roomCode(),
      ownerId: member.id,
      members: [member],
      createdAt: this.options.now(),
      history: [],
      snapshotAccumulator: 0,
      seed: randomInt(1, 2_147_483_647),
    };
    member.room = room;
    this.rooms.set(room.id, room);
    this.joined(member);
    this.broadcastLobby(room);
  }

  private joinRoom(socket: WebSocket, message: Extract<ClientMessage, { type: 'room.join' }>): void {
    const room = [...this.rooms.values()].find(candidate => candidate.code === message.roomCode);
    if (!room || room.state) { this.error(socket, 'room_unavailable'); return; }
    if (room.members.length >= 6) { this.error(socket, 'room_full'); return; }
    const member = this.createMember(socket, message.name, message.hero);
    member.room = room;
    room.members.push(member);
    this.joined(member);
    if (room.members.length === 6) this.startRoom(room);
    else this.broadcastLobby(room);
  }

  private joinQueue(socket: WebSocket, message: Extract<ClientMessage, { type: 'queue.join' }>): void {
    const member = this.createMember(socket, message.name, message.hero);
    this.queue.members.push(member);
    if (this.queue.startedAt === undefined) this.queue.startedAt = this.options.now();
    this.joined(member);
    this.broadcastQueue();
    if (this.queue.members.length >= 6) this.startQueueRoom();
  }

  private joined(member: Member): void {
    const room = member.room;
    this.send(member.socket, {
      version: NETWORK_PROTOCOL_VERSION,
      type: 'room.joined',
      playerId: member.playerId ?? '',
      sessionToken: member.token,
      roomCode: room?.code,
      mode: room?.mode ?? 'casual',
      owner: room?.ownerId === member.id,
    });
  }

  private startQueueRoom(): void {
    const selected = this.queue.members.splice(0, 6);
    if (this.queue.members.length === 0) this.queue.startedAt = undefined;
    else this.queue.startedAt = this.queue.members[0]!.connectedAt;
    const room: Room = {
      id: randomBytes(12).toString('hex'),
      mode: 'casual',
      ownerId: selected[0]!.id,
      members: selected,
      createdAt: this.options.now(),
      history: [],
      snapshotAccumulator: 0,
      seed: randomInt(1, 2_147_483_647),
    };
    this.rooms.set(room.id, room);
    for (const member of selected) member.room = room;
    this.broadcastQueue();
    this.startRoom(room);
  }

  private slotOrder(state: MatchState): PlayerState[] {
    return ['sun-0', 'moon-0', 'sun-1', 'moon-1', 'sun-2', 'moon-2']
      .map(id => state.players.find(player => player.id === id)!)
      .filter(Boolean);
  }

  private startRoom(room: Room): void {
    if (room.state) return;
    const first = room.members.find(member => !member.expired);
    if (!first) return;
    const state = createMatch(first.hero, room.seed, 'normal');
    for (const player of state.players) {
      player.isBot = true;
      player.human = false;
      player.name = `${player.hero} BOT`;
    }
    const used: Record<Team, Set<Hero>> = { sun: new Set(), moon: new Set() };
    for (const [index, member] of room.members.filter(member => !member.expired).entries()) {
      const player = this.slotOrder(state)[index];
      if (!player) break;
      const desired = !used[player.team].has(member.hero) ? member.hero
        : !used[player.team].has(player.hero) ? player.hero
          : HERO_KEYS.find(hero => !used[player.team].has(hero))!;
      configurePlayerHero(player, desired);
      player.human = true;
      player.isBot = false;
      player.name = member.name;
      used[player.team].add(desired);
      member.playerId = player.id;
      member.room = room;
      member.input = idleInput(player);
      member.sequence = 0;
      member.appliedSequence = 0;
      member.confirmed = false;
    }
    state.botDifficulty = 'normal';
    room.state = state;
    room.createdAt = this.options.now();
    room.history = [];
    for (const member of room.members) {
      if (!member.expired && member.playerId) {
        const snapshot = createPlayerSnapshot(state, member.playerId);
        if (snapshot) this.send(member.socket, {
          version: NETWORK_PROTOCOL_VERSION, type: 'match.start', playerId: member.playerId,
          roomCode: room.code, state: snapshot,
        });
      }
    }
    this.broadcastLobby(room);
  }

  private acceptInput(member: Member, message: Extract<ClientMessage, { type: 'input' }>): void {
    if (!member.room?.state || !member.playerId || member.expired) {
      this.error(member.socket!, 'match_required');
      return;
    }
    const now = this.options.now();
    const samples = member.rateSamples.filter(at => now - at < 1000);
    if (samples.length >= NETWORK_RULES.maxMessagesPerSecond) {
      member.rateSamples = samples;
      this.error(member.socket!, 'rate_limited');
      return;
    }
    if (message.sequence !== member.sequence + 1) {
      this.error(member.socket!, message.sequence <= member.sequence ? 'replayed_sequence' : 'sequence_gap');
      return;
    }
    const age = now - message.clientTime;
    if (age > 5000 || age < -1000) {
      this.error(member.socket!, 'stale_input');
      return;
    }
    samples.push(now);
    member.rateSamples = samples;
    member.sequence = message.sequence;
    const previousInput = member.input;
    member.lastClientTime = message.clientTime;
    member.input = { ...message.input };
    const activeInput = message.input.moveX !== 0 || message.input.moveY !== 0 || message.input.fire ||
      message.input.reload || message.input.interact || message.input.skill1 || message.input.skill2 ||
      message.input.ultimate || message.input.echo ||
      Math.hypot(message.input.aimX - previousInput.aimX, message.input.aimY - previousInput.aimY) > 0.05;
    if (activeInput) member.lastInputAt = now;
    if (member.afk || member.disconnectedAt !== undefined) {
      member.afk = false;
      member.disconnectedAt = undefined;
      const player = member.room.state.players.find(actor => actor.id === member.playerId);
      if (player) {
        player.human = true;
        player.isBot = false;
        player.name = member.name;
      }
    }
  }

  private resume(socket: WebSocket, token: string): void {
    const member = this.tokens.get(token);
    if (!member || member.expired || member.disconnectedAt === undefined ||
      this.options.now() - member.disconnectedAt >= this.options.reconnectGraceMs) {
      this.error(socket, 'session_expired');
      return;
    }
    member.socket?.close(4001, 'session_resumed');
    member.socket = socket;
    member.connectedAt = this.options.now();
    member.disconnectedAt = undefined;
    member.afk = false;
    member.lastInputAt = this.options.now();
    member.input = { moveX: 0, moveY: 0, aimX: 15.5, aimY: 10.5 };
    const player = member.room?.state?.players.find(actor => actor.id === member.playerId);
    if (player) {
      player.human = true;
      player.isBot = false;
      player.name = member.name;
    }
    this.send(socket, {
      version: NETWORK_PROTOCOL_VERSION,
      type: 'session.resumed',
      playerId: member.playerId ?? '',
      roomCode: member.room?.code,
      state: member.room?.state && member.playerId
        ? createPlayerSnapshot(member.room.state, member.playerId) : undefined,
    });
    if (member.room) this.broadcastLobby(member.room);
  }

  private onClose(socket: WebSocket): void {
    this.sockets.delete(socket);
    this.socketRateSamples.delete(socket);
    const member = this.memberForSocket(socket);
    if (!member) return;
    member.socket = undefined;
    if (member.room?.state) {
      member.disconnectedAt = this.options.now();
      const player = member.room.state.players.find(actor => actor.id === member.playerId);
      if (player) {
        player.human = false;
        player.isBot = true;
        player.name = `${player.hero} BOT`;
      }
      return;
    }
    this.removeMember(member);
  }

  private removeMember(member: Member): void {
    this.tokens.delete(member.token);
    if (!member.room) {
      this.queue.members = this.queue.members.filter(entry => entry !== member);
      if (!this.queue.members.length) this.queue.startedAt = undefined;
      this.broadcastQueue();
      return;
    }
    const room = member.room;
    if (room.state && member.playerId) {
      const player = room.state.players.find(actor => actor.id === member.playerId);
      if (player) {
        player.human = false;
        player.isBot = true;
        player.name = `${player.hero} BOT`;
      }
    }
    room.members = room.members.filter(entry => entry !== member);
    if (!room.members.length) this.rooms.delete(room.id);
    else {
      if (room.ownerId === member.id) room.ownerId = room.members[0]!.id;
      this.broadcastLobby(room);
    }
  }

  private expireMember(room: Room, member: Member): void {
    member.expired = true;
    this.tokens.delete(member.token);
    member.disconnectedAt = undefined;
    const player = room.state?.players.find(actor => actor.id === member.playerId);
    if (player) {
      player.human = false;
      player.isBot = true;
      player.name = `${player.hero} BOT`;
    }
  }

  private broadcastQueue(): void {
    const now = this.options.now();
    const waitMs = this.queue.startedAt === undefined
      ? 0 : Math.max(0, this.options.lobbyWaitMs - (now - this.queue.startedAt));
    const roster = this.queue.members.map(member => ({
      id: member.id, name: member.name, hero: member.hero, isBot: false, connected: member.socket !== undefined,
    }));
    const message: ServerMessage = {
      version: NETWORK_PROTOCOL_VERSION, type: 'lobby.update', mode: 'casual',
      owner: false, playerCount: this.queue.members.length, roster, waitMs,
    };
    for (const member of this.queue.members) this.send(member.socket, message);
  }

  private broadcastLobby(room: Room): void {
    const now = this.options.now();
    const roster: LobbyPlayer[] = room.state
      ? room.state.players.map(player => ({
        id: player.id, name: player.name, hero: player.hero, isBot: player.isBot,
        connected: room.members.some(member => member.playerId === player.id && member.socket !== undefined),
      }))
      : room.members.map(member => ({
        id: member.id, name: member.name, hero: member.hero, isBot: false, connected: member.socket !== undefined,
      }));
    const message: ServerMessage = {
      version: NETWORK_PROTOCOL_VERSION, type: 'lobby.update', mode: room.mode,
      roomCode: room.code, owner: false, playerCount: room.state ? room.members.filter(m => !m.expired).length : room.members.length,
      roster, waitMs: room.mode === 'casual' ? Math.max(0, this.options.lobbyWaitMs - (now - room.createdAt)) : 0,
    };
    for (const member of room.members) {
      this.send(member.socket, { ...message, owner: member.id === room.ownerId });
    }
  }

  private broadcastSnapshots(room: Room): void {
    if (!room.state) return;
    for (const member of room.members) {
      if (!member.socket || !member.playerId || member.expired) continue;
      const state = createPlayerSnapshot(room.state, member.playerId);
      if (state) this.send(member.socket, {
        version: NETWORK_PROTOCOL_VERSION, type: 'snapshot', state,
        ackSequence: member.appliedSequence, serverTime: this.options.now(),
      });
    }
    this.snapshotCount++;
  }

  private updateLobbies(): void {
    this.lobbyPulse++;
    if (this.lobbyPulse % 10 !== 0) return;
    this.broadcastQueue();
    for (const room of this.rooms.values()) {
      if (!room.state && room.mode === 'custom') this.broadcastLobby(room);
    }
  }

  private pulse(): void {
    const current = performance.now();
    this.accumulator += Math.min(0.25, Math.max(0, (current - this.lastPulse) / 1000));
    this.lastPulse = current;
    let steps = 0;
    while (this.accumulator >= fixedDelta && steps < 5) {
      this.step();
      this.accumulator -= fixedDelta;
      steps++;
    }
    this.updateLobbies();
  }

  private step(): void {
    this.tickCount++;
    const now = this.options.now();
    if (this.queue.startedAt !== undefined && now - this.queue.startedAt >= this.options.lobbyWaitMs &&
      this.queue.members.length > 0) this.startQueueRoom();
    for (const room of this.rooms.values()) {
      if (!room.state) continue;
      for (const member of room.members) {
        if (member.expired) continue;
        if (member.disconnectedAt !== undefined) {
          if (now - member.disconnectedAt >= this.options.reconnectGraceMs) this.expireMember(room, member);
          continue;
        }
        const player = room.state.players.find(actor => actor.id === member.playerId);
        if (room.state.phase !== 'active' || !player?.alive) {
          if (!member.afk) member.lastInputAt = now;
          continue;
        }
        if (member.socket && !member.afk && now - member.lastInputAt >= this.options.afkTakeoverMs) {
          member.afk = true;
          if (player) {
            player.human = false;
            player.isBot = true;
            player.name = `${player.hero} BOT`;
          }
        }
      }
      const inputs = new Map<string, PlayerInput>();
      const rewind = new Map<string, ReadonlyMap<string, Point>>();
      for (const member of room.members) {
        if (!member.playerId || member.expired || member.afk || !member.socket) continue;
        const player = room.state.players.find(actor => actor.id === member.playerId);
        if (!player) continue;
        inputs.set(player.id, member.input);
        member.appliedSequence = member.sequence;
        if (member.input.fire && now >= member.lastClientTime) {
          const rewindMs = Math.min(NETWORK_RULES.maxLagCompensationMs, now - member.lastClientTime);
          this.lastRewindMs = Math.max(this.lastRewindMs, rewindMs);
          const targetTime = now - rewindMs;
          const frame = [...room.history].reverse().find(entry => entry.at <= targetTime);
          if (frame) rewind.set(player.id, frame.positions);
        }
      }
      room.history.push({
        at: now,
        positions: new Map(room.state.players.map(player => [player.id, { x: player.x, y: player.y }])),
      });
      room.history = room.history.filter(frame => now - frame.at <= NETWORK_RULES.maxLagCompensationMs + 250);
      tickGameWithInputs(room.state, inputs, fixedDelta, rewind);
      for (const member of room.members) {
        const action = member.input;
        if (!action) continue;
        member.input = { ...action, skill1: false, skill2: false, ultimate: false, skillCancel: false, echo: undefined };
      }
      room.snapshotAccumulator += fixedDelta;
      const snapshotInterval = 1 / NETWORK_RULES.snapshotRate;
      if (room.snapshotAccumulator + 1e-9 >= snapshotInterval) {
        room.snapshotAccumulator = Math.max(0, room.snapshotAccumulator - snapshotInterval);
        this.broadcastSnapshots(room);
      }
    }
  }
}

export function createGameServer(options?: GameServerOptions): AuthoritativeGameServer {
  return new AuthoritativeGameServer(options);
}
