import Phaser from 'phaser';
import { BALANCE } from '../shared/balance';
import { closestSite, mapFor, type MapId } from '../shared/map';
import type { MatchState, PlayerInput } from '../shared/model';
import { tileVisible, visibleAbilityEffects, visibleEffects, visibleEnemies } from '../shared/simulation';
import { getStage6Copy, type AppLanguage } from '../i18n/stage6';
import { tutorialStepIndex } from '../shared/tutorial';

type Language = AppLanguage;
type TeamColorMode = 'standard' | 'deuteranopia' | 'tritanopia';
type RefValue<T> = { current: T };
type LiveInput = PlayerInput & {
  touchMoveX: number;
  touchMoveY: number;
  touchFire?: boolean;
  touchInteract?: boolean;
  touchReload?: boolean;
  touchSkill1?: boolean;
  touchSkill2?: boolean;
  touchUltimate?: boolean;
  touchSkillCancel?: boolean;
};

const tileSize = 32;
export class BattleScene extends Phaser.Scene {
  private graphics!: Phaser.GameObjects.Graphics;
  private readonly stateRef: RefValue<MatchState | null>;
  private readonly inputRef: RefValue<LiveInput>;
  private readonly language: Language;
  private readonly lowGraphics: boolean;
  private readonly teamColors: TeamColorMode;
  private readonly soundEnabled: boolean;
  private keys?: Record<string, Phaser.Input.Keyboard.Key>;
  private pointerFire = false;
  private mapDrawn = false;
  private audio?: AudioContext;
  private audioWarningShown = false;
  private previousAmmo = -1;
  private previousHumanHp = -1;
  private previousHitConfirm = 0;
  private previousSkillCasts = 0;
  private previousCoreStatus?: MatchState['core']['status'];
  private lastFootstep = 0;
  private lastDraw = 0;

  constructor(
    stateRef: RefValue<MatchState | null>,
    inputRef: RefValue<LiveInput>,
    language: Language,
    lowGraphics = false,
    teamColors: TeamColorMode = 'standard',
    soundEnabled = true,
  ) {
    super('Battle');
    this.stateRef = stateRef;
    this.inputRef = inputRef;
    this.language = language;
    this.lowGraphics = lowGraphics;
    this.teamColors = teamColors;
    this.soundEnabled = soundEnabled;
  }

  create(): void {
    this.graphics = this.add.graphics();
    this.graphics.setDepth(5);
    const map = mapFor(this.stateRef.current?.mapId);
    this.cameras.main.setBounds(0, 0, map[0]!.length * tileSize, map.length * tileSize);
    this.cameras.main.setZoom(1.65);
    this.drawMap();
    this.keys = this.input.keyboard?.addKeys('W,A,S,D,R,E,ONE,TWO,Q,ESC') as Record<string, Phaser.Input.Keyboard.Key>;
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      this.inputRef.current.aimX = pointer.worldX / tileSize;
      this.inputRef.current.aimY = pointer.worldY / tileSize;
    });
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (pointer.leftButtonDown()) {
        this.pointerFire = true;
        if (this.stateRef.current && !this.stateRef.current.players.find(player => player.human)?.alive) {
          this.inputRef.current.echo = { x: pointer.worldX / tileSize, y: pointer.worldY / tileSize };
        }
      }
    });
    this.input.on('pointerup', () => { this.pointerFire = false; });
    const human = this.stateRef.current?.players.find(player => player.human);
    if (human) this.cameras.main.centerOn(human.x * tileSize, human.y * tileSize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.audio && this.audio.state !== 'closed') {
        void this.audio.close().catch(error => console.warn('Audio context could not be closed.', error));
      }
    });
  }

  update(time: number): void {
    const state = this.stateRef.current;
    const human = state?.players.find(player => player.human);
    const keys = this.keys;
    if (!state || !human || !keys) return;
    const live = this.inputRef.current;
    live.moveX = Number(keys.D!.isDown) - Number(keys.A!.isDown) + live.touchMoveX;
    live.moveY = Number(keys.S!.isDown) - Number(keys.W!.isDown) + live.touchMoveY;
    live.moveX = Math.max(-1, Math.min(1, live.moveX));
    live.moveY = Math.max(-1, Math.min(1, live.moveY));
    live.fire = this.pointerFire || !!live.touchFire;
    live.reload = keys.R!.isDown || !!live.touchReload;
    live.interact = keys.E!.isDown || !!live.touchInteract;
    live.skill1 = live.skill1 || Phaser.Input.Keyboard.JustDown(keys.ONE!) || !!live.touchSkill1;
    live.skill2 = live.skill2 || Phaser.Input.Keyboard.JustDown(keys.TWO!) || !!live.touchSkill2;
    live.ultimate = live.ultimate || (human.hero === 'UMAY' ? keys.Q!.isDown : Phaser.Input.Keyboard.JustDown(keys.Q!)) || !!live.touchUltimate;
    live.skillCancel = live.skillCancel || keys.ESC!.isDown || !!live.touchSkillCancel;
    this.cameras.main.centerOn(human.x * tileSize, human.y * tileSize);
    if (human.ammo < this.previousAmmo) {
      if (this.soundEnabled) this.playShot();
      if (!this.lowGraphics) this.cameras.main.shake(BALANCE.feedback.recoilDurationMs, BALANCE.feedback.recoilIntensity);
    }
    const skillCasts = human.skillCasts ?? 0;
    if (skillCasts > this.previousSkillCasts) this.playSkillCue();
    if (state.core.status === 'planted' && this.previousCoreStatus !== 'planted') this.playCoreCue();
    if (Math.hypot(live.moveX, live.moveY) > 0.1 && time - this.lastFootstep > 360) {
      this.playFootstep();
      this.lastFootstep = time;
    }
    const precisionHit = (human.lastHitPrecision && human.hp < this.previousHumanHp) ||
      (human.hitConfirmPrecision && human.hitConfirm > this.previousHitConfirm);
    if (precisionHit) {
      if (this.soundEnabled) this.playPrecisionHit();
      if (!this.lowGraphics) navigator.vibrate?.(BALANCE.feedback.precisionVibrationMs);
    }
    this.previousAmmo = human.ammo;
    this.previousHumanHp = human.hp;
    this.previousHitConfirm = human.hitConfirm;
    this.previousSkillCasts = skillCasts;
    this.previousCoreStatus = state.core.status;
    if (time - this.lastDraw >= 1000 / (this.lowGraphics ? BALANCE.graphics.lowDrawRate : BALANCE.tickRate)) {
      this.lastDraw = time;
      this.drawWorld(state, human);
    }
  }

  private drawMap(): void {
    if (this.mapDrawn) return;
    this.mapDrawn = true;
    const mapId: MapId = this.stateRef.current?.mapId ?? 'market';
    const grid = mapFor(mapId);
    const harbor = mapId === 'harbor';
    const graphics = this.add.graphics();
    graphics.setDepth(0);
    grid.forEach((row, y) => [...row].forEach((tile, x) => {
      const px = x * tileSize;
      const py = y * tileSize;
      const color = tile === '#'
        ? harbor ? 0x29323a : 0x26313c
        : tile === 'A' || tile === 'B'
          ? harbor ? tile === 'A' ? 0x7f604d : 0x596f7d : 0x8f7658
          : harbor ? 0x46525b : 0x495449;
      graphics.fillStyle(color, 1);
      graphics.fillRect(px, py, tileSize, tileSize);
      if (!this.lowGraphics) {
        graphics.lineStyle(1, 0x18232a, 0.42);
        graphics.strokeRect(px, py, tileSize, tileSize);
      }
      if (tile === 'b' && !this.lowGraphics) {
        graphics.fillStyle(harbor ? 0x687763 : 0x6c8953, 1);
        graphics.fillCircle(px + 12, py + 17, 8);
        graphics.fillCircle(px + 22, py + 13, 7);
        graphics.fillStyle(0xacc277, 0.8);
        graphics.fillCircle(px + 13, py + 15, 2);
      }
      if (tile === 'A' || tile === 'B') {
        graphics.fillStyle(harbor ? tile === 'A' ? 0xd27d49 : 0x6f9bb2 : tile === 'A' ? 0xd2ad67 : 0x9b8054, 0.45);
        graphics.fillCircle(px + 16, py + 16, 10);
      }
    }));
    const mapCopy = getStage6Copy(this.language);
    const labels = harbor ? mapCopy.harborCallouts : mapCopy.marketCallouts;
    for (const [label, x, y] of labels) {
      this.add.text(x * tileSize, y * tileSize, label, {
        color: '#f6d897', fontFamily: 'Arial', fontSize: harbor ? '9px' : '12px', fontStyle: 'bold',
      }).setDepth(6);
    }
  }

  private drawWorld(state: MatchState, human: NonNullable<MatchState['players'][number]>): void {
    const graphics = this.graphics;
    graphics.clear();
    const map = mapFor(state.mapId);
    const width = map[0]!.length;
    const height = map.length;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!tileVisible(state, human.team, { x: x + 0.5, y: y + 0.5 })) {
          graphics.fillStyle(0x0b111a, 0.72);
          graphics.fillRect(x * tileSize, y * tileSize, tileSize, tileSize);
        }
      }
    }
    for (const smoke of visibleEffects(state, human.team)) {
      if (smoke.kind === 'wall' && smoke.endX !== undefined && smoke.endY !== undefined) {
        graphics.lineStyle(9, smoke.ownerTeam === human.team ? 0x6da6be : 0x9f6860, 0.9);
        graphics.lineBetween(smoke.x * tileSize, smoke.y * tileSize, smoke.endX * tileSize, smoke.endY * tileSize);
      } else {
        const color = smoke.kind === 'toxic' ? 0x70b75b : smoke.kind === 'blackout' ? 0x161923 :
          smoke.kind === 'trap' ? 0xf0c44e : smoke.kind === 'ice' ? 0x75dfff :
            smoke.kind === 'turret' ? 0x97adbe : smoke.ownerTeam === human.team ? 0x7f68a3 : 0x303743;
        graphics.fillStyle(color, smoke.kind === 'trap' ? 0.9 : 0.65);
        graphics.fillCircle(smoke.x * tileSize, smoke.y * tileSize, smoke.radius * tileSize);
      }
    }
    for (const marker of state.echoMarkers) {
      if (marker.ownerTeam === human.team) continue;
      graphics.lineStyle(marker.warning > 0 ? 3 : 2, 0xffc83d, 0.95);
      graphics.strokeCircle(marker.x * tileSize, marker.y * tileSize, BALANCE.echo.radius * tileSize);
      if (marker.warning > 0) {
        graphics.fillStyle(0xffc83d, 0.3);
        graphics.fillCircle(marker.x * tileSize, marker.y * tileSize, 7);
      }
    }
    for (const effect of visibleAbilityEffects(state, human.team)) {
      const color = effect.mode === 'heal' ? 0x70d497 : effect.mode === 'reveal' ? 0x79d6e8 :
        effect.mode === 'vortex' ? 0xb984ef : effect.mode === 'storm' || effect.mode === 'ray' ? 0xffc83d : 0xff745f;
      const alpha = effect.warning > 0 ? 0.9 : 0.5;
      if (effect.kind === 'line' && effect.endX !== undefined && effect.endY !== undefined) {
        graphics.lineStyle(effect.warning > 0 ? 3 : 5, color, alpha);
        graphics.lineBetween(effect.x * tileSize, effect.y * tileSize, effect.endX * tileSize, effect.endY * tileSize);
      } else {
        const radius = effect.radius * tileSize;
        graphics.lineStyle(effect.warning > 0 ? 3 : 2, color, alpha);
        graphics.strokeCircle(effect.x * tileSize, effect.y * tileSize, radius);
        if (effect.warning === 0) {
          graphics.fillStyle(color, 0.13);
          graphics.fillCircle(effect.x * tileSize, effect.y * tileSize, radius);
        }
      }
    }
    const carrier = state.players.find(actor => actor.id === state.core.carrierId);
    const enemies = visibleEnemies(state, human.team);
    const coreKnown = state.core.status === 'planted' ||
      state.core.status === 'carried' && (carrier?.team === human.team || carrier !== undefined && enemies.includes(carrier)) ||
      state.core.status === 'dropped' && human.team === state.attackers && tileVisible(state, human.team, state.core);
    if (coreKnown) {
      graphics.fillStyle(state.core.status === 'planted' ? 0xff594f : 0xffc83d, 1);
      graphics.fillCircle(state.core.x * tileSize, state.core.y * tileSize, 9);
      graphics.lineStyle(2, 0xffffff, 0.9);
      graphics.strokeCircle(state.core.x * tileSize, state.core.y * tileSize, 14);
    }
    for (const target of state.players) {
      if (!target.alive) {
        if (target.team === human.team || tileVisible(state, human.team, target)) {
          const x = target.x * tileSize;
          const y = target.y * tileSize;
          graphics.lineStyle(2, target.team === human.team ? 0x69baff : 0xff8278, 0.75);
          graphics.strokeCircle(x, y, 8);
          graphics.lineBetween(x - 4, y - 4, x + 4, y + 4);
          graphics.lineBetween(x + 4, y - 4, x - 4, y + 4);
          const reviver = state.players.find(actor => actor.alive && actor.hero === 'UMAY' &&
            actor.reviveTargetId === target.id && (actor.team === human.team || enemies.includes(actor)));
          if (reviver && reviver.reviveProgress > 0) {
            graphics.lineStyle(2, 0xf2d16b, 0.95);
            graphics.strokeCircle(x, y, 15);
            graphics.fillStyle(0x111827, 0.95);
            graphics.fillRect(x - 12, y + 17, 24, 3);
            graphics.fillStyle(0xf2d16b, 0.95);
            graphics.fillRect(x - 12, y + 17, 24 * Math.min(1,
              reviver.reviveProgress / BALANCE.skills.umayRevive.channel), 3);
          }
        }
        continue;
      }
      const echoSeen = state.echoMarkers.some(marker => marker.ownerTeam === human.team && marker.reveal > 0 &&
        target.team !== human.team && Math.hypot(target.x - marker.x, target.y - marker.y) <= BALANCE.echo.radius);
      if (target.team !== human.team && !enemies.includes(target) && !echoSeen) continue;
      const x = target.x * tileSize;
      const y = target.y * tileSize;
      const color = target.team === human.team
        ? this.teamColors === 'tritanopia' ? 0x42c89b : 0x52a9ff
        : this.teamColors === 'standard' ? 0xff6159 : 0xf2a43a;
      graphics.fillStyle(color, 1);
      if (target.team !== human.team && this.teamColors !== 'standard') {
        graphics.fillTriangle(x, y - 11, x - 10, y + 8, x + 10, y + 8);
      } else graphics.fillCircle(x, y, 10);
      if (target.shieldTime > 0) {
        graphics.lineStyle(3, 0x85d8ff, 0.9);
        graphics.strokeCircle(x, y, 16);
      }
      if (target.hero === 'KOR' && target.ultimateTime > 0) {
        graphics.lineStyle(2, 0xff962e, 0.9);
        graphics.strokeCircle(x, y, 19);
      }
      if (target.hero === 'VEGA' && target.weaponCharge > 0) {
        const length = BALANCE.heroes.VEGA.range * tileSize;
        graphics.lineStyle(2, 0x72dfff, 0.85);
        graphics.lineBetween(x, y, x + Math.cos(target.shotAngle) * length, y + Math.sin(target.shotAngle) * length);
      }
      graphics.lineStyle(3, target.human ? 0xffc83d : 0x14202c, 1);
      graphics.strokeCircle(x, y, 12);
      if (target.shotFlash > 0) {
        graphics.fillStyle(0xffc83d, 0.9);
        graphics.fillCircle(x + Math.cos(target.shotAngle) * 16, y + Math.sin(target.shotAngle) * 16, 7);
      }
      if (target.damageFlash > BALANCE.feedback.damageFlashThreshold) {
        graphics.fillStyle(0xffffff, 0.9);
        graphics.fillCircle(x, y, 15);
        const damageLabel = this.add.text(x + 10, y - 20, `${target.lastDamage}`, { color: target.lastHitPrecision ? '#ffe36a' : '#ffffff', fontSize: '12px', fontStyle: 'bold' }).setDepth(11);
        this.time.delayedCall(350, () => damageLabel.destroy());
      }
      graphics.fillStyle(0x111827, 1);
      graphics.fillRect(x - 12, y - 19, 24, 4);
      graphics.fillStyle(target.hp > BALANCE.feedback.lowHealthThreshold ? 0x70d497 : 0xff765f, 1);
      graphics.fillRect(x - 12, y - 19, 24 * target.hp / BALANCE.heroes[target.hero].hp, 4);
    }
    if (state.trainingMode === 'tutorial') {
      const step = tutorialStepIndex(state);
      const marker = step === 0
        ? { x: human.x, y: human.y - BALANCE.tutorial.movementMarkerDistance }
        : step === 4 ? closestSite(human, state.mapId)
          : state.players.find(actor => actor.team !== human.team && actor.alive) ?? human;
      const x = marker.x * tileSize;
      const y = marker.y * tileSize;
      graphics.lineStyle(2, 0xffc83d, 0.95);
      graphics.strokeCircle(x, y, 18);
      graphics.lineBetween(x - 24, y, x - 12, y);
      graphics.lineBetween(x + 12, y, x + 24, y);
      graphics.lineBetween(x, y - 24, x, y - 12);
      graphics.lineBetween(x, y + 12, x, y + 24);
    } else if (state.trainingMode === 'range') {
      for (const target of state.players.filter(actor => actor.isBot && actor.team !== human.team)) {
        graphics.lineStyle(2, 0xffc83d, 0.72);
        graphics.strokeCircle(target.x * tileSize, target.y * tileSize, BALANCE.player.radius * tileSize + 7);
      }
    }
    if (human.hitConfirm > 0) {
      const aim = this.inputRef.current;
      const x = aim.aimX * tileSize;
      const y = aim.aimY * tileSize;
      const color = human.hitConfirmPrecision ? 0xffd24a : 0xffffff;
      graphics.lineStyle(2, color, 0.95);
      graphics.lineBetween(x - 8, y - 8, x - 3, y - 3);
      graphics.lineBetween(x + 8, y - 8, x + 3, y - 3);
      graphics.lineBetween(x - 8, y + 8, x - 3, y + 3);
      graphics.lineBetween(x + 8, y + 8, x + 3, y + 3);
    }
  }

  private playShot(): void {
    this.playTone(220, 75, 0.07, 'triangle', 0.035);
  }

  private playPrecisionHit(): void {
    this.playTone(660, 440, 0.08, 'sine', 0.035);
  }

  private playSkillCue(): void {
    this.playTone(430, 720, 0.12, 'sawtooth', 0.02);
  }

  private playCoreCue(): void {
    this.playTone(310, 180, 0.22, 'triangle', 0.03);
  }

  private playFootstep(): void {
    this.playTone(135, 95, 0.045, 'sine', 0.008);
  }

  private playTone(
    startFrequency: number,
    endFrequency: number,
    duration: number,
    type: OscillatorType,
    volume: number,
  ): void {
    if (!this.soundEnabled || this.audioWarningShown) return;
    try {
      this.audio ??= new AudioContext();
      if (this.audio.state === 'suspended') {
        void this.audio.resume().catch(error => this.warnAudio(error));
      }
      const oscillator = this.audio.createOscillator();
      const gain = this.audio.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(startFrequency, this.audio.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(endFrequency, this.audio.currentTime + duration);
      gain.gain.setValueAtTime(volume, this.audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.audio.currentTime + duration);
      oscillator.connect(gain);
      gain.connect(this.audio.destination);
      oscillator.start();
      oscillator.stop(this.audio.currentTime + duration);
    } catch (error) {
      this.warnAudio(error);
    }
  }

  private warnAudio(error: unknown): void {
    this.audioWarningShown = true;
    console.warn('Optional synthesized audio is unavailable.', error);
  }
}
