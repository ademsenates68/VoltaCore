import { BALANCE, type Hero } from '../shared/balance';
import {
  NETWORK_PROTOCOL_VERSION,
  NETWORK_RULES,
  type ClientRequest,
  type ServerMessage,
} from '../shared/network';
import type { MatchState, PlayerInput } from '../shared/model';
import { predictPlayerMovement } from '../shared/simulation';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'closed';

interface SnapshotFrame {
  state: MatchState;
  receivedAt: number;
}

interface PendingInput {
  sequence: number;
  input: PlayerInput;
}

interface OnlineClientCallbacks {
  onMessage: (message: ServerMessage) => void;
  onStatus: (status: ConnectionStatus) => void;
  onState: (state: MatchState) => void;
}

export interface OnlineIdentity {
  idToken: string;
  hero: Hero;
}

type OnlineIdentityProvider = () => Promise<OnlineIdentity>;

function validServerMessage(value: unknown): value is ServerMessage {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const message = value as Record<string, unknown>;
  return message.version === NETWORK_PROTOCOL_VERSION &&
    typeof message.type === 'string' &&
    ['hello', 'identity.ready', 'room.joined', 'lobby.update', 'match.start', 'snapshot', 'session.resumed', 'error'].includes(message.type);
}

function copyInput(input: PlayerInput): PlayerInput {
  return {
    moveX: input.moveX, moveY: input.moveY, aimX: input.aimX, aimY: input.aimY,
    fire: input.fire, reload: input.reload, interact: input.interact,
    skill1: input.skill1, skill2: input.skill2, ultimate: input.ultimate,
    skillCancel: input.skillCancel,
    echo: input.echo ? { x: input.echo.x, y: input.echo.y } : undefined,
  };
}

export class OnlineGameClient {
  private readonly url: string;
  private readonly callbacks: OnlineClientCallbacks;
  private readonly identityProvider: OnlineIdentityProvider;
  private socket?: WebSocket;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private connectTimer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private hasJoined = false;
  private identityReady = false;
  private retryCount = 0;
  private sequence = 0;
  private clockOffset = 0;
  private playerId?: string;
  private sessionToken?: string;
  private pending: PendingInput[] = [];
  private snapshots: SnapshotFrame[] = [];
  private predictedState?: MatchState;

  constructor(url: string, identityProvider: OnlineIdentityProvider, callbacks: OnlineClientCallbacks) {
    this.url = url;
    this.identityProvider = identityProvider;
    this.callbacks = callbacks;
  }

  async connect(): Promise<void> {
    if (this.identityReady && this.socket?.readyState === WebSocket.OPEN) return;
    await this.openSocket(false);
  }

  createRoom(hero: Hero): void {
    this.send({ type: 'room.create', hero });
  }

  joinRoom(roomCode: string, hero: Hero): void {
    this.send({ type: 'room.join', roomCode, hero });
  }

  joinCasual(hero: Hero): void {
    this.send({ type: 'queue.join', hero });
  }

  joinRanked(hero: Hero): void {
    this.send({ type: 'ranked.join', hero });
  }

  queueParty(partyId: string): void { this.send({ type: 'party.queue', partyId }); }
  queueRankedParty(partyId: string): void { this.send({ type: 'ranked.party.queue', partyId }); }
  startRoom(): void { this.send({ type: 'room.start' }); }
  leave(): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.send({ type: 'room.leave' });
    this.dispose();
  }

  selectHero(hero: Hero): void {
    this.send({ type: 'hero.select', hero });
  }

  confirmHero(): void { this.send({ type: 'hero.confirm' }); }

  sendInput(input: PlayerInput): void {
    if (this.socket?.readyState !== WebSocket.OPEN || !this.playerId) return;
    const cleanInput = copyInput(input);
    const sequence = ++this.sequence;
    this.pending.push({ sequence, input: cleanInput });
    if (this.predictedState) this.applyPrediction(this.predictedState, cleanInput);
    this.send({
      type: 'input',
      sequence,
      clientTime: Date.now() + this.clockOffset,
      input: cleanInput,
    });
    if (this.predictedState) this.callbacks.onState(this.getRenderState() ?? this.predictedState);
  }

  getRenderState(): MatchState | undefined {
    if (!this.predictedState) return undefined;
    const state = structuredClone(this.predictedState);
    if (!this.playerId || this.snapshots.length < 2) return state;
    const renderAt = performance.now() - NETWORK_RULES.interpolationDelayMs;
    let older: SnapshotFrame | undefined;
    let newer: SnapshotFrame | undefined;
    for (let index = 1; index < this.snapshots.length; index++) {
      const left = this.snapshots[index - 1]!;
      const right = this.snapshots[index]!;
      if (left.receivedAt <= renderAt && renderAt <= right.receivedAt) {
        older = left;
        newer = right;
        break;
      }
    }
    if (!older || !newer) return state;
    const span = Math.max(1, newer.receivedAt - older.receivedAt);
    const alpha = Math.max(0, Math.min(1, (renderAt - older.receivedAt) / span));
    for (const player of state.players) {
      if (player.id === this.playerId) continue;
      const before = older.state.players.find(actor => actor.id === player.id);
      const after = newer.state.players.find(actor => actor.id === player.id);
      if (!before || !after) continue;
      player.x = before.x + (after.x - before.x) * alpha;
      player.y = before.y + (after.y - before.y) * alpha;
    }
    return state;
  }

  dispose(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.socket?.close(1000, 'client_leave');
    this.callbacks.onStatus('closed');
  }

  get connected(): boolean {
    return this.identityReady && this.socket?.readyState === WebSocket.OPEN;
  }

  private async openSocket(resume: boolean): Promise<void> {
    if (this.stopped) throw new Error('connection_closed');
    this.callbacks.onStatus(resume ? 'reconnecting' : 'connecting');
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(this.url);
      this.socket = socket;
      let opened = false;
      let settled = false;
      this.connectTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        socket.close();
        reject(new Error('connection_timeout'));
      }, 8000);
      socket.addEventListener('open', () => { opened = true; });
      socket.addEventListener('message', event => {
        let raw: unknown;
        try { raw = JSON.parse(String(event.data)); } catch { return; }
        if (!validServerMessage(raw)) return;
        const message = raw;
        if (message.type === 'hello') {
          this.clockOffset = message.serverTime - Date.now();
          void this.identityProvider().then(identity =>
            this.send({ type: 'identity.connect', idToken: identity.idToken, hero: identity.hero }))
            .catch(error => {
              if (settled) return;
              settled = true;
              if (this.connectTimer) clearTimeout(this.connectTimer);
              socket.close();
              reject(error);
            });
        } else if (message.type === 'identity.ready') {
          this.identityReady = true;
          this.callbacks.onStatus('connected');
          if (resume && this.sessionToken) this.send({ type: 'session.resume', token: this.sessionToken });
          if (!settled) {
            settled = true;
            if (this.connectTimer) clearTimeout(this.connectTimer);
            resolve();
          }
        } else if (message.type === 'error' && !settled) {
          settled = true;
          if (this.connectTimer) clearTimeout(this.connectTimer);
          reject(new Error(message.code));
        } else if (message.type === 'room.joined') {
          this.sessionToken = message.sessionToken;
          this.playerId = message.playerId || this.playerId;
          this.hasJoined = true;
        } else if (message.type === 'match.start') {
          this.playerId = message.playerId;
          this.reconcile(message.state, 0);
        } else if (message.type === 'snapshot') {
          this.reconcile(message.state, message.ackSequence);
        } else if (message.type === 'session.resumed') {
          this.playerId = message.playerId;
          if (message.state) this.reconcile(message.state, this.sequence);
          this.retryCount = 0;
        }
        this.callbacks.onMessage(message);
      });
      socket.addEventListener('close', () => {
        this.identityReady = false;
        if (!settled && !opened) {
          settled = true;
          if (this.connectTimer) clearTimeout(this.connectTimer);
          reject(new Error('connection_failed'));
        }
        if (this.stopped) return;
        if (this.hasJoined && this.sessionToken) this.scheduleReconnect();
        else this.callbacks.onStatus('closed');
      });
      socket.addEventListener('error', () => {
        if (!settled && !opened) {
          settled = true;
          if (this.connectTimer) clearTimeout(this.connectTimer);
          reject(new Error('connection_failed'));
        }
      });
    });
  }

  private scheduleReconnect(): void {
    if (this.retryTimer || this.stopped) return;
    this.callbacks.onStatus('reconnecting');
    const delay = Math.min(5000, 250 * 2 ** Math.min(this.retryCount++, 4));
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      void this.openSocket(true).catch(() => this.scheduleReconnect());
    }, delay);
  }

  private send(message: ClientRequest): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({ ...message, version: NETWORK_PROTOCOL_VERSION }));
  }

  private reconcile(snapshot: MatchState, ackSequence: number): void {
    const receivedAt = performance.now();
    this.snapshots.push({ state: structuredClone(snapshot), receivedAt });
    this.snapshots = this.snapshots.slice(-12);
    this.pending = this.pending.filter(entry => entry.sequence > ackSequence);
    this.predictedState = structuredClone(snapshot);
    for (const entry of this.pending) this.applyPrediction(this.predictedState, entry.input);
    this.callbacks.onState(this.getRenderState() ?? this.predictedState);
  }

  private applyPrediction(state: MatchState, input: PlayerInput): void {
    if (!this.playerId) return;
    const position = predictPlayerMovement(state, this.playerId, input, 1 / BALANCE.tickRate);
    const player = state.players.find(actor => actor.id === this.playerId);
    if (position && player) {
      player.x = position.x;
      player.y = position.y;
      if (state.core.status === 'carried' && state.core.carrierId === player.id) {
        state.core.x = player.x;
        state.core.y = player.y;
      }
    }
  }
}
