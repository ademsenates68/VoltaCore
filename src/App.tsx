import { useEffect, useRef, useState } from 'react';
import { BALANCE, type Hero } from './shared/balance';
import { closestSite, MARKET_MAP, type Point } from './shared/map';
import type { BotDifficulty, MatchState, PlayerInput } from './shared/model';
import { confirmHeroSelection, createMatch, getCompositionWarnings, selectHero, tickGame, tileVisible, visibleEnemies } from './shared/simulation';

type Language = 'tr' | 'en';
type Screen = 'home' | 'match';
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

const copy = {
  tr: {
    offline: 'ÇEVRİMDIŞI BOT MAÇI', title: 'VOLTA CORE', subtitle: 'Çarşı’da taktik, görüş ve zamanlama kazanır.',
    select: 'KAHRAMANINI SEÇ', start: 'MAÇA BAŞLA', chosen: 'SEÇİLDİ', easy: 'KOLAY', back: 'ANA MENÜ',
    objective: 'AMAÇ', plant: 'CORE’U KUR', defuse: 'CORE’U ÇÖZ', protect: 'CORE’U KORU',
    attack: 'HÜCUM', defend: 'SAVUNMA', round: 'RAUNT', reload: 'DOLDUR', interact: 'ETKİLEŞİM',
    result: 'MAÇ SONUCU', victory: 'ZAFER', defeat: 'YENİLGİ', restart: 'YENİ MAÇ', bot: 'BOT',
    preparation: 'HAZIRLIK', planted: 'CORE KURULDU', dropped: 'CORE YERDE', echo: 'ECHO İŞARETİ KOY',
    controls: 'WASD hareket · Fare nişan/ateş · R doldur · E etkileşim · 1/2 yetenek · Q ulti',
    move: 'HAREKET', fire: 'ATEŞ', skill1: 'YETENEK 1', skill2: 'YETENEK 2', ultimate: 'ULTİ',
    division: 'VOLTA TAKTİK BİRİMİ', selection: 'OYUNCU', map: 'ÇARŞI', siteA: 'FISKIYE', siteB: 'SAAT',
    cleanSight: 'GÖRÜŞ HATTI TEMİZ', visible: 'HEDEF GÖRÜNÜYOR', magazine: 'ŞARJÖR',
    easyDifficulty: 'KOLAY', normalDifficulty: 'NORMAL', hardDifficulty: 'ZOR',
    easyTag: 'KOLAY', draft: 'KAHRAMAN SEÇİMİ', lockPick: 'SEÇİMİ ONAYLA',
    suggestions: 'TAKIM ÖNERİLERİ', composition: 'TAKIM DENGESİ', noWarnings: 'DENGELİ TAKIM',
    warningSupport: 'Destek eksik', warningVision: 'Bilgi/görüş eksik', warningFrontline: 'Ön hat eksik',
    normal: 'Normal', hard: 'Zor', difficulty: 'BOT ZORLUĞU',
    cancel: 'İPTAL',
    footer: 'ÇEVRİMDIŞI OYUN · HESAP GEREKMEZ',
  },
  en: {
    offline: 'OFFLINE BOT MATCH', title: 'VOLTA CORE', subtitle: 'Tactics, vision, and timing decide the Market.',
    select: 'CHOOSE YOUR HERO', start: 'START MATCH', chosen: 'SELECTED', easy: 'EASY', back: 'MAIN MENU',
    objective: 'OBJECTIVE', plant: 'PLANT THE CORE', defuse: 'DEFUSE THE CORE', protect: 'PROTECT THE CORE',
    attack: 'ATTACK', defend: 'DEFENSE', round: 'ROUND', reload: 'RELOAD', interact: 'INTERACT',
    result: 'MATCH RESULT', victory: 'VICTORY', defeat: 'DEFEAT', restart: 'NEW MATCH', bot: 'BOT',
    preparation: 'PREPARATION', planted: 'CORE PLANTED', dropped: 'CORE DROPPED', echo: 'PLACE ECHO PING',
    controls: 'WASD move · Mouse aim/fire · R reload · E interact · 1/2 skills · Q ultimate',
    move: 'MOVE', fire: 'FIRE', skill1: 'SKILL 1', skill2: 'SKILL 2', ultimate: 'ULT',
    division: 'VOLTA TACTICAL DIVISION', selection: 'PLAYER', map: 'MARKET', siteA: 'FOUNTAIN', siteB: 'CLOCK',
    cleanSight: 'NO TARGETS IN SIGHT', visible: 'TARGETS IN SIGHT', magazine: 'MAGAZINE',
    easyDifficulty: 'EASY', normalDifficulty: 'NORMAL', hardDifficulty: 'HARD',
    easyTag: 'EASY', draft: 'HERO SELECT', lockPick: 'LOCK PICK',
    suggestions: 'TEAM SUGGESTIONS', composition: 'TEAM BALANCE', noWarnings: 'BALANCED TEAM',
    warningSupport: 'Missing support', warningVision: 'Missing scouting/control', warningFrontline: 'Missing frontline',
    normal: 'Normal', hard: 'Hard', difficulty: 'BOT DIFFICULTY',
    cancel: 'CANCEL',
    footer: 'OFFLINE PLAY · NO ACCOUNT REQUIRED',
  },
} as const;

const heroCopy: Record<Hero, { title: string; role: Record<Language, string>; kit: Record<Language, string>; color: string }> = {
  KOR: { title: 'KOR', role: { tr: 'Öncü · Kolay', en: 'Entry · Easy' }, kit: { tr: 'Hızlı atılma · Kör edici flaş', en: 'Quick dash · Blinding flash' }, color: '#ff7a1a' },
  SIS: { title: 'SIS', role: { tr: 'Duman kontrolü', en: 'Smoke control' }, kit: { tr: 'Görüş kapatan duman · Toksik alan', en: 'Vision-blocking smoke · Toxic zone' }, color: '#8a4fd8' },
  ATMACA: { title: 'ATMACA', role: { tr: 'Gözcü · Keskin nişancı', en: 'Scout · Marksman' }, kit: { tr: 'Tarama oku · Sersemleten şok oku', en: 'Reveal arrow · Stun shock arrow' }, color: '#e6b84d' },
  KILIT: { title: 'KILIT', role: { tr: 'Savunma · Kolay', en: 'Sentinel · Easy' }, kit: { tr: 'Tuzak teli · Geçici bariyer', en: 'Trap wire · Temporary barrier' }, color: '#4f7fa8' },
  DEMIR: { title: 'DEMIR', role: { tr: 'Tank · Kolay', en: 'Tank · Easy' }, kit: { tr: 'Ön kalkan · Omuz hücumu', en: 'Front shield · Shoulder charge' }, color: '#bf6656' },
  UMAY: { title: 'UMAY', role: { tr: 'Destek · Kolay', en: 'Support · Easy' }, kit: { tr: 'Şifa çemberi · Takım diriltme', en: 'Healing circle · Team revive' }, color: '#67c9a5' },
  VEGA: { title: 'VEGA', role: { tr: 'Keskin nişancı', en: 'Sniper' }, kit: { tr: 'Şarjlı tüfek · Buz mayını', en: 'Charged rifle · Frost mine' }, color: '#69a6dc' },
  BORA: { title: 'BORA', role: { tr: 'Büyücü', en: 'Mage' }, kit: { tr: 'Yıldırım çizgisi · Girdap', en: 'Lightning line · Vortex' }, color: '#bd83eb' },
};

const emptyInput = (): LiveInput => ({ moveX: 0, moveY: 0, touchMoveX: 0, touchMoveY: 0, aimX: 15.5, aimY: 10.5 });
const tileSize = 32;
const mapWidth = MARKET_MAP[0]!.length;
const heroes = Object.keys(BALANCE.heroes) as Hero[];
export default function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [hero, setHero] = useState<Hero>('KOR');
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('easy');
  const [language, setLanguage] = useState<Language>('tr');
  const [revision, setRevision] = useState(0);
  const [gameLoading, setGameLoading] = useState(false);
  const [gameError, setGameError] = useState<string | null>(null);
  const [stick, setStick] = useState<Point>({ x: 0, y: 0 });
  const stateRef = useRef<MatchState | null>(null);
  const inputRef = useRef<LiveInput>(emptyInput());
  const canvasRef = useRef<HTMLDivElement>(null);
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const text = copy[language];
  const state = stateRef.current;
  const player = state?.players.find(actor => actor.human);
  const compositionWarnings = player && state
    ? getCompositionWarnings(state.players.filter(actor => actor.team === player.team).map(actor => actor.hero))
    : [];
  const warningLabels: Record<string, string> = {
    support: text.warningSupport, vision: text.warningVision, frontline: text.warningFrontline,
  };

  function startMatch(): void {
    stateRef.current = createMatch(hero, Date.now(), botDifficulty);
    inputRef.current = emptyInput();
    setScreen('match');
    setRevision(value => value + 1);
  }

  useEffect(() => {
    if (screen !== 'match') return;
    const interval = window.setInterval(() => {
      if (stateRef.current) {
        tickGame(stateRef.current, inputRef.current);
        inputRef.current.skill1 = false;
        inputRef.current.skill2 = false;
        inputRef.current.ultimate = false;
        inputRef.current.skillCancel = false;
        inputRef.current.touchSkill1 = false;
        inputRef.current.touchSkill2 = false;
        inputRef.current.touchSkillCancel = false;
        setRevision(value => value + 1);
      }
      inputRef.current.echo = undefined;
    }, 1000 / BALANCE.tickRate);
    return () => window.clearInterval(interval);
  }, [screen]);

  useEffect(() => {
    if (screen !== 'match' || !canvasRef.current) return;
    let cancelled = false;
    let destroyGame: (() => void) | undefined;
    setGameLoading(true);
    setGameError(null);

    void Promise.all([import('phaser'), import('./game/BattleScene')]).then(([phaserModule, sceneModule]) => {
      if (cancelled || !canvasRef.current) return;
      const Phaser = phaserModule.default;
      const game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: canvasRef.current,
        width: mapWidth * tileSize,
        height: Math.round((mapWidth * tileSize) * 9 / 16),
        backgroundColor: '#26313c',
        render: { antialias: true, pixelArt: false },
        scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
        scene: [new sceneModule.BattleScene(stateRef, inputRef, language)],
      });
      destroyGame = () => game.destroy(true);
      setGameLoading(false);
    }).catch(error => {
      if (cancelled) return;
      setGameLoading(false);
      setGameError(error instanceof Error ? error.message : String(error));
    });

    return () => {
      cancelled = true;
      destroyGame?.();
    };
  }, [screen, language]);

  function hold(key: 'fire' | 'interact' | 'reload' | 'skill1' | 'skill2' | 'ultimate' | 'cancel', active: boolean): void {
    switch (key) {
      case 'fire': inputRef.current.touchFire = active; break;
      case 'interact': inputRef.current.touchInteract = active; break;
      case 'reload': inputRef.current.touchReload = active; break;
      case 'skill1': if (!active) inputRef.current.skill1 = true; break;
      case 'skill2': if (!active) inputRef.current.skill2 = true; break;
      case 'ultimate': inputRef.current.touchUltimate = active; break;
      case 'cancel': inputRef.current.touchSkillCancel = active; break;
    }
  }

  function setTouchAction(event: React.PointerEvent<HTMLButtonElement>, key: 'fire' | 'interact' | 'reload' | 'skill1' | 'skill2' | 'ultimate' | 'cancel', active: boolean): void {
    event.preventDefault();
    event.stopPropagation();
    if (active) event.currentTarget.setPointerCapture(event.pointerId);
    if (!active && event.type === 'pointercancel' && (key === 'skill1' || key === 'skill2' || key === 'ultimate')) {
      inputRef.current.skillCancel = true;
      return;
    }
    hold(key, active);
  }

  function joystickStart(event: React.PointerEvent<HTMLDivElement>): void {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    touchRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    joystickMove(event);
  }

  function joystickMove(event: React.PointerEvent<HTMLDivElement>): void {
    if (!touchRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const dx = event.clientX - touchRef.current.x;
    const dy = event.clientY - touchRef.current.y;
    const length = Math.max(1, Math.hypot(dx, dy));
    const ratio = Math.min(1, 38 / length);
    const x = dx / length * ratio;
    const y = dy / length * ratio;
    inputRef.current.touchMoveX = x;
    inputRef.current.touchMoveY = y;
    setStick({ x: x * 38, y: y * 38 });
  }

  function joystickEnd(event: React.PointerEvent<HTMLDivElement>): void {
    event.stopPropagation();
    touchRef.current = null;
    inputRef.current.touchMoveX = 0;
    inputRef.current.touchMoveY = 0;
    setStick({ x: 0, y: 0 });
  }

  if (screen === 'home') {
    return (
      <main className="home-shell">
        <div className="ambient ambient-one" />
        <div className="ambient ambient-two" />
        <header className="topline">
          <span className="wordmark">V<span>·</span>C</span>
          <div className="offline-pill"><i />{text.offline}</div>
          <button className="language-toggle" onClick={() => setLanguage(language === 'tr' ? 'en' : 'tr')}>{language.toUpperCase()} / {language === 'tr' ? 'EN' : 'TR'}</button>
        </header>
        <section className="hero-intro">
          <div className="eyebrow">{text.division} <span>01 / 07</span></div>
          <h1>{text.title}<span className="title-dot">.</span></h1>
          <p>{text.subtitle}</p>
          <div className="season-tag"><span className="sun-mark">✳</span> CORE RUSH <span className="tag-divider">/</span> {text.map}</div>
        </section>
        <section className="selection-panel">
          <div className="section-head">
            <div><span className="section-kicker">01 — {text.selection}</span><h2>{text.select}</h2></div>
            <span className="selection-count">01 <b>/</b> 08</span>
          </div>
          <div className="hero-cards">
            {heroes.map((item, index) => (
              <button key={item} className={`hero-card ${hero === item ? 'selected' : ''}`} style={{ '--hero-color': heroCopy[item].color } as React.CSSProperties} onClick={() => setHero(item)}>
                <div className={`hero-art hero-art-${item.toLowerCase()}`}>
                  <div className="hero-halo" />
                  <div className="hero-person"><span className="person-head" /><span className="person-body" /><span className="person-tool" /></div>
                  <span className="hero-number">0{index + 1}</span>
                </div>
                <div className="hero-info"><div><h3>{heroCopy[item].title}</h3><span>{heroCopy[item].role[language]}</span></div><span className="pick-mark">{hero === item ? '✓' : '+'}</span></div>
                <p>{heroCopy[item].kit[language]}</p>
                {BALANCE.heroes[item].easy && <span className="easy-tag">{text.easyTag}</span>}
                {hero === item && <span className="chosen-label">{text.chosen}</span>}
              </button>
            ))}
          </div>
          <div className="composition-suggestions"><b>{text.suggestions}</b>{Object.entries(BALANCE.compositions).map(([name, lineup]) =>
            <span key={name}>{name}: {lineup.join(' + ')}</span>)}</div>
          <div className="launch-row">
            <div className="match-details"><span className="detail-icon">3×3</span><div><b>CORE RUSH</b><small>{text.offline} · 5 BOT</small>
              <div className="difficulty-select" role="group" aria-label={text.difficulty}>
                {(['easy', 'normal', 'hard'] as const).map(level => <button key={level} className={botDifficulty === level ? 'active' : ''} aria-pressed={botDifficulty === level} onClick={() => setBotDifficulty(level)}>
                  {level === 'easy' ? text.easyDifficulty : level === 'normal' ? text.normalDifficulty : text.hardDifficulty}
                </button>)}
              </div>
            </div></div>
            <button className="primary-button" onClick={startMatch}><span>{text.start}</span><span className="button-arrow">↗</span></button>
          </div>
        </section>
        <footer className="home-footer"><span>© VOLTA CORE</span><span>{text.footer}</span><span>BUILD 0.1</span></footer>
      </main>
    );
  }

  if (!state || !player) return null;
  const objective = state.core.status === 'planted'
    ? player.team === state.attackers ? text.protect : text.defuse
    : player.team === state.attackers ? text.plant : text.protect;
  const side = player.team === state.attackers ? text.attack : text.defend;
  const minutes = Math.floor((state.core.status === 'planted' ? state.core.fuse : state.roundTime) / 60);
  const seconds = Math.floor((state.core.status === 'planted' ? state.core.fuse : state.roundTime) % 60).toString().padStart(2, '0');
  const visible = visibleEnemies(state, player.team);
  const carrier = state.players.find(actor => actor.id === state.core.carrierId);
  const coreKnown = state.core.status === 'planted' ||
    state.core.status === 'carried' && (carrier?.team === player.team || carrier !== undefined && visible.includes(carrier)) ||
    state.core.status === 'dropped' && player.team === state.attackers && tileVisible(state, player.team, state.core);
  const objectivePoint = coreKnown ? state.core : closestSite(player);
  const echoRevealed = state.players.filter(actor => actor.alive && actor.team !== player.team &&
    state.echoMarkers.some(marker => marker.ownerTeam === player.team && marker.reveal > 0 &&
      Math.hypot(actor.x - marker.x, actor.y - marker.y) <= BALANCE.echo.radius));
  const minimapEnemies = [...new Set([...visible, ...echoRevealed])];
  const bots = state.players.filter(actor => !actor.human);

  return (
    <main className="match-shell" data-revision={revision}>
      <div className="game-viewport" ref={canvasRef} />
      {(gameLoading || gameError) && (
        <div className={`game-load-status${gameError ? ' error' : ''}`} role={gameError ? 'alert' : 'status'}>
          {gameError ? `Game failed to load: ${gameError}` : language === 'tr' ? 'OYUN YÜKLENİYOR' : 'LOADING GAME'}
        </div>
      )}
      <div className="match-vignette" />
      <header className="match-header">
        <button className="exit-button" onClick={() => setScreen('home')} aria-label={text.back}>←</button>
        <div className="match-brand"><b>VOLTA<span>·</span>CORE</b><small>{text.offline}</small></div>
        <div className="round-score"><div><span className="team-dot sun-dot" />{state.score.sun}</div><span className="score-separator">:</span><div>{state.score.moon}<span className="team-dot moon-dot" /></div><small>{text.round} {state.round}/5</small></div>
        <div className="round-clock"><span>{state.phase === 'hero-select' ? `${Math.ceil(state.phaseTime)}s` : `${minutes}:${seconds}`}</span><small>{state.phase === 'hero-select' ? text.draft : state.phase === 'preparation' ? text.preparation : side}</small></div>
        <div className="objective-chip"><small>{text.objective}</small><b>{objective}</b><span className="objective-pip" /></div>
      </header>

      <aside className="roster-panel"><span className="roster-title">{text.map} <i>·</i> {side}</span>{bots.map(bot => <div key={bot.id} className={`roster-entry ${bot.team === player.team ? 'ally' : ''}`}><span className="roster-glyph">{bot.hero.slice(0, 1)}</span><span>{bot.hero}</span><b>{text.bot}</b><i className={bot.alive ? 'alive' : 'down'} /></div>)}</aside>

      <aside className="mini-map" aria-label={text.map}>
        <div className="mini-map-label">{text.map} <span>· CORE RUSH</span></div>
        <svg viewBox={`0 0 ${mapWidth} ${MARKET_MAP.length}`} role="img" aria-label={text.map}>
          <rect width={mapWidth} height={MARKET_MAP.length} fill="#3f4a4a" />
          {MARKET_MAP.flatMap((row, y) => [...row].flatMap((tile, x) => {
            if (tile === '#') return [<rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#202a34" />];
            if (tile === 'b') return [<rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#687a52" />];
            if (tile === 'A' || tile === 'B') return [<rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={tile === 'A' ? '#b69a5d' : '#a7794b'} />];
            return [];
          }))}
          {state.players.filter(actor => actor.alive && actor.team === player.team).map(actor =>
            <circle key={actor.id} cx={actor.x} cy={actor.y} r={actor.human ? 0.48 : 0.33} fill={actor.human ? '#ffc83d' : '#54aaff'} stroke="#17202c" strokeWidth=".12" />)}
          {minimapEnemies.map(actor => <circle key={actor.id} cx={actor.x} cy={actor.y} r=".36" fill="#ff625b" stroke="#17202c" strokeWidth=".12" />)}
          {coreKnown && <path d={`M ${state.core.x} ${state.core.y - 0.48} L ${state.core.x + 0.42} ${state.core.y} L ${state.core.x} ${state.core.y + 0.48} L ${state.core.x - 0.42} ${state.core.y} Z`} fill="#ffc83d" stroke="#17202c" strokeWidth=".1" />}
        </svg>
      </aside>
      {state.notices.length > 0 && <aside className="kill-feed">{state.notices.map((notice, index) => <span key={`${notice}-${index}`}>{notice}</span>)}</aside>}

      <div className="objective-marker" style={{ left: `${Math.max(15, Math.min(85, 50 + (objectivePoint.x - player.x) * 2.5))}%` }}><span>◆</span><b>{state.core.status === 'planted' ? 'CORE' : 'A / B'}</b><i /></div>
      <div className="visibility-note">{visible.length ? `${visible.length} ${text.visible}` : text.cleanSight}</div>

      {state.phase === 'preparation' && <div className="phase-toast"><span>{text.preparation}</span><b>{Math.ceil(state.phaseTime)}s</b></div>}
      {state.phase === 'round-result' && <div className="phase-toast round-toast"><span>{text.round} {state.round} · {state.roundWinner === player.team ? text.victory : text.defeat}</span><b>+</b></div>}
      {state.phase === 'hero-select' && <div className="draft-overlay">
        <section className="draft-card" aria-label={text.draft}>
          <header><div><small>{text.draft} · {text.map}</small><h2>{text.select}</h2></div><b>{Math.ceil(state.phaseTime)}s</b></header>
          <div className="draft-roster">{state.players.filter(actor => actor.team === player.team).map(actor =>
            <span key={actor.id} className={actor.human ? 'human-pick' : ''}>{actor.hero}{actor.human ? '' : ` · ${text.bot}`}</span>)}</div>
          <div className="draft-heroes">{heroes.map(item => <button key={item} className={player.hero === item ? 'selected' : ''} style={{ '--hero-color': heroCopy[item].color } as React.CSSProperties}
            onClick={() => { if (selectHero(state, item)) { setHero(item); setRevision(value => value + 1); } }}>
            <b>{item}</b><small>{heroCopy[item].role[language]}</small>
          </button>)}</div>
          <div className="draft-composition"><b>{text.composition}</b>
            {compositionWarnings.length === 0
              ? <span className="balanced-composition">{text.noWarnings}</span>
              : compositionWarnings.map(warning => <span key={warning}>{warningLabels[warning]}</span>)}
          </div>
          <div className="draft-suggestions"><b>{text.suggestions}</b>{Object.entries(BALANCE.compositions).map(([name, lineup]) =>
            <span key={name}>{name}: {lineup.join(' + ')}</span>)}</div>
          <button className="primary-button draft-confirm" onClick={() => { confirmHeroSelection(state); setRevision(value => value + 1); }}>{text.lockPick}<span className="button-arrow">✓</span></button>
        </section>
      </div>}

      <section className="player-hud">
        <div className="player-avatar" style={{ '--hero-color': heroCopy[player.hero].color } as React.CSSProperties}>{player.hero.slice(0, 1)}<span>01</span></div>
        <div className="hp-panel"><div className="hp-label"><b>{player.hero}</b><span>{player.alive ? `${player.hp} HP` : 'ECHO'}</span></div><div className="hp-track"><i style={{ width: `${player.hp / BALANCE.heroes[player.hero].hp * 100}%` }} /></div></div>
        <div className="ammo-panel"><strong>{player.ammo.toString().padStart(2, '0')}</strong><span> / ∞</span><small>{player.reload > 0 ? `${text.reload} ${player.reload.toFixed(1)}s` : text.magazine}</small></div>
        <div className="skill-readout"><span>1 <b>{player.hero === 'SIS' ? player.smokeCharges : player.skillCooldown > 0 ? player.skillCooldown.toFixed(0) : '●'}</b></span><span>2 <b>{player.skillCooldown2 > 0 ? player.skillCooldown2.toFixed(0) : '●'}</b></span><span>Q <b>{player.ultimateCharge}/{BALANCE.ultimateCost[player.hero]}</b></span></div>
      </section>

      <div className="desktop-controls">{text.controls}</div>
      <div className="touch-controls">
        <div className="joystick" onPointerDown={joystickStart} onPointerMove={joystickMove} onPointerUp={joystickEnd} onPointerCancel={joystickEnd}>
          <span className="stick-nub" style={{ transform: `translate(${stick.x}px, ${stick.y}px)` }} /><small>{text.move}</small>
        </div>
        <div className="action-pad">
          <button className="action-button interaction-button" onPointerDown={event => setTouchAction(event, 'interact', true)} onPointerUp={event => setTouchAction(event, 'interact', false)} onPointerCancel={event => setTouchAction(event, 'interact', false)}>{text.interact}<small>E</small></button>
          <button className="action-button skill-button" onPointerDown={event => setTouchAction(event, 'skill1', true)} onPointerUp={event => setTouchAction(event, 'skill1', false)} onPointerCancel={event => setTouchAction(event, 'skill1', false)}>{text.skill1}<small>1</small></button>
          <button className="action-button skill-button" onPointerDown={event => setTouchAction(event, 'skill2', true)} onPointerUp={event => setTouchAction(event, 'skill2', false)} onPointerCancel={event => setTouchAction(event, 'skill2', false)}>{text.skill2}<small>2</small></button>
          <button className="action-button reload-button" onPointerDown={event => setTouchAction(event, 'reload', true)} onPointerUp={event => setTouchAction(event, 'reload', false)} onPointerCancel={event => setTouchAction(event, 'reload', false)}>{text.reload}<small>R</small></button>
          <button className="action-button ultimate-button" onPointerDown={event => setTouchAction(event, 'ultimate', true)} onPointerUp={event => setTouchAction(event, 'ultimate', false)} onPointerCancel={event => setTouchAction(event, 'ultimate', false)}>{text.ultimate}<small>Q</small></button>
          <button className="action-button cancel-button" onPointerDown={event => setTouchAction(event, 'cancel', true)} onPointerUp={event => setTouchAction(event, 'cancel', false)} onPointerCancel={event => setTouchAction(event, 'cancel', false)}>{text.cancel}<small>×</small></button>
          <button className="action-button fire-button" onPointerDown={event => setTouchAction(event, 'fire', true)} onPointerUp={event => setTouchAction(event, 'fire', false)} onPointerCancel={event => setTouchAction(event, 'fire', false)}>{text.fire}<small>◎</small></button>
        </div>
      </div>

      {state.phase === 'finished' && <div className="result-overlay"><div className="result-card"><span className="result-kicker">{text.result} · CORE RUSH</span><div className="result-emblem">{state.winner === player.team ? '✦' : '◌'}</div><h2>{state.winner === player.team ? text.victory : text.defeat}</h2><p>{state.score.sun} <i>:</i> {state.score.moon} <span>· {state.round} {text.round}</span></p><div className="result-bots">{bots.map(bot => <span key={bot.id}>{bot.hero} <b>BOT</b></span>)}</div><button className="primary-button" onClick={startMatch}>{text.restart}<span className="button-arrow">↻</span></button><button className="text-button" onClick={() => setScreen('home')}>{text.back}</button></div></div>}
    </main>
  );
}
