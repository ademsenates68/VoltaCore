import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { BALANCE, type Hero } from './shared/balance';
import { closestSite, mapFor, type MapId, type Point } from './shared/map';
import type { BotDifficulty, MatchState, PlayerInput } from './shared/model';
import { confirmHeroSelection, createMatch, createPracticeMatch, getCompositionWarnings, selectHero, tickGame, tileVisible, visibleEnemies } from './shared/simulation';
import { OnlineGameClient, type ConnectionStatus } from './client/online-game-client';
import type { ServerMessage } from './shared/network';
import { canUseOnlineMode } from './account/access';
import { firebaseConfigured, onlineAuthAvailable } from './account/firebase-config';
import type { AccountProfile } from './account/account-service';
import { LegalPanel } from './account/LegalPanel';
import { getStage6Copy, type AppLanguage } from './i18n/stage6';
import { tutorialStepIndex, TUTORIAL_STEP_COUNT } from './shared/tutorial';

const AccountPanel = lazy(() => import('./account/AccountPanel').then(module => ({ default: module.AccountPanel })));

type Language = AppLanguage;
type TeamColorMode = 'standard' | 'deuteranopia' | 'tritanopia';
type Screen = 'home' | 'account' | 'privacy' | 'terms' | 'online' | 'lobby' | 'match';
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
    footer: 'ÇEVRİMDIŞI OYUN · HESAP GEREKMEZ', online: 'ÇEVRİMİÇİ MODLAR',
    onlineTitle: 'GERÇEK OYUNCULARLA OYNA', onlineDesc: 'Oda koduyla arkadaşlarını çağır veya gerçek oyuncu kuyruğuna katıl.',
    customRoom: 'ÖZEL ODA OLUŞTUR', joinRoom: 'ODA KODUYLA KATIL', playerName: 'OYUNCU ADI', roomCode: '6 HANELİ ODA KODU',
    join: 'KATIL', casual: 'RASTGELE MAÇ ARA', lobby: 'MAÇ LOBİSİ', waiting: 'OYUNCULAR BEKLENİYOR',
    startRoom: 'MAÇI BAŞLAT', leaveRoom: 'LOBİDEN AYRIL', connected: 'BAĞLI', connecting: 'BAĞLANIYOR',
    reconnecting: 'YENİDEN BAĞLANIYOR', disconnected: 'BAĞLANTI KESİLDİ', wait: 'Bot doldurma süresi',
    players: 'OYUNCULAR', room: 'ODA', onlineLabel: 'ÇEVRİMİÇİ MAÇ', backOnline: 'ÇEVRİMİÇİ MENÜYE DÖN',
    errorConnection: 'Sunucuya bağlanılamadı. Sunucunun çalıştığını ve adresini kontrol et.',
    errorCodes: 'Oda kodu geçersiz veya oda dolu.', errorSession: 'Maç oturumunun süresi doldu. Yeniden katıl.',
    errorGeneric: 'İstek reddedildi.',
    account: 'HESAP', privacy: 'GİZLİLİK', terms: 'KOŞULLAR', authenticationRequired: 'Önce yapılandırılmış bir hesap ve takma ad gerekir.',
    partyNotReady: 'Partideki herkes maç sunucusuna bağlanmalı.', queueFull: 'Kuyruk şu anda dolu.',
    ranked: 'RANKED KUYRUĞU', rankedWait: 'Bekleme süresi', rankedEstimate: 'Tahmin edilemiyor',
    rankedLevelRequired: 'Ranked için hesap seviyesi en az 5 olmalı.',
    rankedRankGap: 'Parti rank farkı en fazla iki kademe olabilir.',
    rankedCooldown: 'Ranked terk cezası uygulanıyor; yaklaşık {seconds} saniye daha bekle.',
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
    footer: 'OFFLINE PLAY · NO ACCOUNT REQUIRED', online: 'ONLINE MODES',
    onlineTitle: 'PLAY WITH REAL PLAYERS', onlineDesc: 'Invite friends with a room code or join the real-player casual queue.',
    customRoom: 'CREATE CUSTOM ROOM', joinRoom: 'JOIN WITH ROOM CODE', playerName: 'PLAYER NAME', roomCode: '6-DIGIT ROOM CODE',
    join: 'JOIN', casual: 'FIND CASUAL MATCH', lobby: 'MATCH LOBBY', waiting: 'WAITING FOR PLAYERS',
    startRoom: 'START MATCH', leaveRoom: 'LEAVE LOBBY', connected: 'CONNECTED', connecting: 'CONNECTING',
    reconnecting: 'RECONNECTING', disconnected: 'DISCONNECTED', wait: 'Bot fill in',
    players: 'PLAYERS', room: 'ROOM', onlineLabel: 'ONLINE MATCH', backOnline: 'BACK TO ONLINE MENU',
    errorConnection: 'Could not connect. Check that the game server is running and reachable.',
    errorCodes: 'Room code is invalid or the room is full.', errorSession: 'The match session expired. Join again.',
    errorGeneric: 'Request was rejected.',
    account: 'ACCOUNT', privacy: 'PRIVACY', terms: 'TERMS', authenticationRequired: 'A configured account and nickname are required first.',
    partyNotReady: 'Every party member must connect to the match server.', queueFull: 'The queue is currently full.',
    ranked: 'RANKED QUEUE', rankedWait: 'Time waiting', rankedEstimate: 'Estimate unavailable',
    rankedLevelRequired: 'Ranked requires account level 5 or higher.',
    rankedRankGap: 'Party rank spread cannot exceed two tiers.',
    rankedCooldown: 'Ranked abandonment cooldown: wait about {seconds} more seconds.',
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
const mapWidth = mapFor()[0]!.length;
const heroes = Object.keys(BALANCE.heroes) as Hero[];
export default function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [legalReturnScreen, setLegalReturnScreen] = useState<Screen>('home');
  const [hero, setHero] = useState<Hero>('KOR');
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('easy');
  const [language, setLanguage] = useState<Language>('tr');
  const [selectedMap, setSelectedMap] = useState<MapId>('market');
  const [teamColorMode, setTeamColorMode] = useState<TeamColorMode>('standard');
  const [lowGraphics, setLowGraphics] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tutorialStatus, setTutorialStatus] = useState<'new' | 'skipped' | 'completed'>('new');
  const [fullscreenError, setFullscreenError] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<Event | null>(null);
  const [revision, setRevision] = useState(0);
  const [gameLoading, setGameLoading] = useState(false);
  const [gameError, setGameError] = useState<string | null>(null);
  const [stick, setStick] = useState<Point>({ x: 0, y: 0 });
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [accountProfile, setAccountProfile] = useState<AccountProfile | null>(null);
  const [roomCode, setRoomCode] = useState<string | undefined>();
  const [networkStatus, setNetworkStatus] = useState<ConnectionStatus>('closed');
  const [lobby, setLobby] = useState<Extract<ServerMessage, { type: 'lobby.update' }> | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [networkErrorRetryMs, setNetworkErrorRetryMs] = useState<number | undefined>();
  const stateRef = useRef<MatchState | null>(null);
  const networkRef = useRef<OnlineGameClient | null>(null);
  const inputRef = useRef<LiveInput>(emptyInput());
  const canvasRef = useRef<HTMLDivElement>(null);
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const text = copy[language];
  const s6 = getStage6Copy(language);
  const updateAccountProfile = useCallback((profile: AccountProfile | null) => setAccountProfile(profile), []);
  const onlineAccess = canUseOnlineMode({
    configured: firebaseConfigured,
    providerEnabled: onlineAuthAvailable,
    authenticated: authUser !== null,
    nickname: accountProfile?.nickname,
    policiesAccepted: accountProfile?.acceptedPolicyVersion === '1',
  });
  const state = stateRef.current;
  const player = state?.players.find(actor => actor.human);
  const compositionWarnings = player && state
    ? getCompositionWarnings(state.players.filter(actor => actor.team === player.team).map(actor => actor.hero))
    : [];
  const warningLabels: Record<string, string> = {
    support: text.warningSupport, vision: text.warningVision, frontline: text.warningFrontline,
  };

  useEffect(() => {
    if (!firebaseConfigured) return;
    let active = true;
    let unsubscribe = (): void => {};
    void Promise.all([import('./account/firebase-client'), import('firebase/auth')]).then(([client, authModule]) => {
      if (!active) return;
      unsubscribe = authModule.onAuthStateChanged(client.auth, user => {
        setAuthUser(user);
        setAccountProfile(null);
        if (!user) {
          networkRef.current?.dispose();
          networkRef.current = null;
          stateRef.current = null;
          setLobby(null);
          setScreen(current => ['online', 'lobby', 'match'].includes(current) ? 'home' : current);
          return;
        }
        void import('./account/account-service').then(({ accountAction }) =>
          accountAction<AccountProfile>({ action: 'initialize' })).then(updateAccountProfile)
          .catch(error => setNetworkError(error instanceof Error ? error.message : 'account_unavailable'));
      });
    }).catch(error => setNetworkError(error instanceof Error ? error.message : 'account_unavailable'));
    return () => {
      active = false;
      unsubscribe();
    };
  }, [updateAccountProfile]);

  useEffect(() => {
    try {
      const savedMap = localStorage.getItem('volta.map');
      if (savedMap === 'market' || savedMap === 'harbor') setSelectedMap(savedMap);
      const savedColors = localStorage.getItem('volta.team-colors');
      if (savedColors === 'standard' || savedColors === 'deuteranopia' || savedColors === 'tritanopia') setTeamColorMode(savedColors);
      setLowGraphics(localStorage.getItem('volta.low-graphics') === 'true');
      setSoundEnabled(localStorage.getItem('volta.sound') !== 'false');
      const savedTutorial = localStorage.getItem('volta.tutorial');
      if (savedTutorial === 'skipped' || savedTutorial === 'completed') setTutorialStatus(savedTutorial);
    } catch (error) {
      console.warn('Local preferences are unavailable.', error);
    }
    if ('serviceWorker' in navigator && import.meta.env.MODE === 'production') {
      void navigator.serviceWorker.register('/service-worker.js').catch(error => {
        console.error('Offline shell registration failed.', error);
      });
    }
    const onInstall = (event: Event): void => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    window.addEventListener('beforeinstallprompt', onInstall);
    return () => window.removeEventListener('beforeinstallprompt', onInstall);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.teamColors = teamColorMode;
    try {
      localStorage.setItem('volta.map', selectedMap);
      localStorage.setItem('volta.team-colors', teamColorMode);
      localStorage.setItem('volta.low-graphics', String(lowGraphics));
      localStorage.setItem('volta.sound', String(soundEnabled));
    } catch (error) {
      console.warn('Local preferences could not be saved.', error);
    }
  }, [language, lowGraphics, selectedMap, soundEnabled, teamColorMode]);

  useEffect(() => {
    if (!['online', 'lobby'].includes(screen) || onlineAccess) return;
    networkRef.current?.dispose();
    networkRef.current = null;
    stateRef.current = null;
    setLobby(null);
    setScreen('home');
  }, [onlineAccess, screen]);

  function startMatch(): void {
    networkRef.current?.dispose();
    networkRef.current = null;
    setLobby(null);
    setRoomCode(undefined);
    stateRef.current = createMatch(hero, Date.now(), botDifficulty, selectedMap);
    inputRef.current = emptyInput();
    setScreen('match');
    setRevision(value => value + 1);
  }

  function startPractice(mode: 'tutorial' | 'range'): void {
    networkRef.current?.dispose();
    networkRef.current = null;
    setLobby(null);
    setRoomCode(undefined);
    stateRef.current = createPracticeMatch(hero, selectedMap, mode);
    inputRef.current = emptyInput();
    setScreen('match');
    setSettingsOpen(false);
    setFullscreenError(null);
    setRevision(value => value + 1);
  }

  function skipTutorial(): void {
    setTutorialStatus('skipped');
    try {
      localStorage.setItem('volta.tutorial', 'skipped');
    } catch (error) {
      console.warn('Tutorial status could not be saved.', error);
    }
  }

  async function toggleFullscreen(): Promise<void> {
    setFullscreenError(null);
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
      const orientation = globalThis.screen.orientation as ScreenOrientation & { lock?: (orientation: string) => Promise<void> };
      if (document.fullscreenElement && orientation.lock) await orientation.lock('landscape');
    } catch (error) {
      console.warn('Fullscreen or landscape lock is unavailable.', error);
      setFullscreenError(s6.fullscreenFailed);
    }
  }

  async function installApp(): Promise<void> {
    const prompt = installPrompt as (Event & { prompt?: () => Promise<void> }) | null;
    if (!prompt?.prompt) return;
    await prompt.prompt();
    setInstallPrompt(null);
  }

  function createOnlineClient(): OnlineGameClient {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const serverUrl = import.meta.env.VITE_GAME_SERVER_URL || `${protocol}//${window.location.hostname}:8787/ws`;
    return new OnlineGameClient(serverUrl, async () => {
      const { auth } = await import('./account/firebase-client');
      if (!auth.currentUser) throw new Error('authentication_required');
      return { idToken: await auth.currentUser.getIdToken(), hero };
    }, {
      onStatus: setNetworkStatus,
      onState: nextState => {
        stateRef.current = nextState;
        setRevision(value => value + 1);
      },
      onMessage: message => {
        if (message.type === 'room.joined') {
          setRoomCode(message.roomCode);
          setScreen('lobby');
        } else if (message.type === 'lobby.update') {
          setLobby(message);
          setScreen(current => current === 'match' ? current : 'lobby');
        } else if (message.type === 'match.start') {
          stateRef.current = message.state;
          setScreen('match');
          setRevision(value => value + 1);
        } else if (message.type === 'session.resumed' && message.state) {
          stateRef.current = message.state;
          setScreen('match');
          setRevision(value => value + 1);
        } else if (message.type === 'error') {
          setNetworkError(message.code);
          setNetworkErrorRetryMs(message.code === 'ranked_cooldown' ? message.retryAfterMs : undefined);
          if (message.code === 'session_expired') {
            networkRef.current?.dispose();
            networkRef.current = null;
            stateRef.current = null;
            setLobby(null);
            setScreen('online');
          }
        }
      },
    });
  }

  function joinOnline(action: 'create' | 'join' | 'casual' | 'ranked'): void {
    if (!onlineAccess) {
      setNetworkError('authentication_required');
      return;
    }
    networkRef.current?.dispose();
    setNetworkError(null);
    setLobby(null);
    setRoomCode(undefined);
    setNetworkStatus('connecting');
    const client = createOnlineClient();
    networkRef.current = client;
    void client.connect().then(() => {
      if (action === 'create') client.createRoom(hero);
      else if (action === 'join') client.joinRoom(roomCodeInput, hero);
      else if (action === 'ranked') client.joinRanked(hero);
      else client.joinCasual(hero);
    }).catch(() => {
      setNetworkError('connection_failed');
      setScreen('online');
    });
  }

  async function preparePartyConnection(): Promise<void> {
    if (!onlineAccess) throw new Error('authentication_required');
    if (networkRef.current?.connected) return;
    networkRef.current?.dispose();
    const client = createOnlineClient();
    networkRef.current = client;
    setNetworkError(null);
    await client.connect();
  }

  function queueParty(partyId: string): void {
    if (!onlineAccess || !networkRef.current?.connected) {
      setNetworkError('authentication_required');
      return;
    }
    networkRef.current.queueParty(partyId);
  }

  function queueRankedParty(partyId: string): void {
    if (!onlineAccess || !networkRef.current?.connected) {
      setNetworkError('authentication_required');
      return;
    }
    networkRef.current.queueRankedParty(partyId);
  }

  const partyErrorText = networkError === 'party_members_not_ready'
    ? text.partyNotReady
    : networkError === 'queue_full' ? text.queueFull
      : networkError === 'ranked_level_required' ? text.rankedLevelRequired
        : networkError === 'ranked_party_rank_gap' ? text.rankedRankGap
          : networkError === 'ranked_cooldown'
            ? text.rankedCooldown.replace('{seconds}', String(Math.ceil((networkErrorRetryMs ?? 0) / 1000)))
      : networkError === 'auth_unavailable' || networkError === 'not_authenticated'
        ? text.authenticationRequired : networkError ? text.errorGeneric : undefined;

  function exitOnline(): void {
    networkRef.current?.leave();
    networkRef.current = null;
    stateRef.current = null;
    setLobby(null);
    setRoomCode(undefined);
    setScreen('online');
  }

  useEffect(() => {
    if (screen !== 'match') return;
    const interval = window.setInterval(() => {
      if (stateRef.current) {
        const network = networkRef.current;
        if (network) {
          network.sendInput(inputRef.current);
          const renderState = network.getRenderState();
          if (renderState) stateRef.current = renderState;
        } else {
          tickGame(stateRef.current, inputRef.current);
          if (stateRef.current.trainingMode === 'tutorial' &&
            tutorialStepIndex(stateRef.current) === TUTORIAL_STEP_COUNT && tutorialStatus !== 'completed') {
            setTutorialStatus('completed');
            try {
              localStorage.setItem('volta.tutorial', 'completed');
            } catch (error) {
              console.warn('Tutorial status could not be saved.', error);
            }
          }
        }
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
  }, [screen, tutorialStatus]);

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
        render: { antialias: !lowGraphics, pixelArt: false, powerPreference: lowGraphics ? 'low-power' : 'high-performance' },
        scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
        scene: [new sceneModule.BattleScene(stateRef, inputRef, language, lowGraphics, teamColorMode, soundEnabled)],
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
  }, [screen, language, lowGraphics, teamColorMode, soundEnabled]);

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

  if (screen === 'account' && firebaseConfigured) {
    return (
      <Suspense fallback={<main className="home-shell"><p className="network-status">{language === 'tr' ? 'HESAP YÜKLENİYOR' : 'LOADING ACCOUNT'}</p></main>}>
        <AccountPanel
          language={language}
          user={authUser}
          isPartyReady={networkRef.current?.connected ?? false}
          onlineError={partyErrorText}
          onProfile={updateAccountProfile}
          onBack={() => setScreen('home')}
          onToggleLanguage={() => setLanguage(current => current === 'tr' ? 'en' : 'tr')}
          onOpenLegal={kind => { setLegalReturnScreen('account'); setScreen(kind); }}
          onPrepareParty={preparePartyConnection}
          onQueueParty={queueParty}
          onQueueRankedParty={queueRankedParty}
        />
      </Suspense>
    );
  }

  if (screen === 'privacy' || screen === 'terms') {
    return <LegalPanel language={language} kind={screen} onBack={() => setScreen(legalReturnScreen)}
      onToggleLanguage={() => setLanguage(current => current === 'tr' ? 'en' : 'tr')} />;
  }

  if (screen === 'home') {
    return (
      <main className="home-shell">
        <div className="ambient ambient-one" />
        <div className="ambient ambient-two" />
        <header className="topline">
          <span className="wordmark">V<span>·</span>C</span>
          <div className="offline-pill"><i />{text.offline}</div>
          <div className="home-header-actions">
            {firebaseConfigured && <button className="text-button" onClick={() => setScreen('account')}>{text.account}</button>}
            {installPrompt && <button className="text-button" onClick={() => void installApp()}>{s6.installApp}</button>}
            <button className="text-button" onClick={() => setSettingsOpen(value => !value)}>{s6.settings}</button>
            <button className="language-toggle" onClick={() => setLanguage(language === 'tr' ? 'en' : 'tr')}>{language.toUpperCase()} / {language === 'tr' ? 'EN' : 'TR'}</button>
          </div>
        </header>
        <section className="hero-intro">
          <div className="eyebrow">{text.division} <span>01 / 07</span></div>
          <h1>{text.title}<span className="title-dot">.</span></h1>
          <p>{text.subtitle}</p>
          <div className="season-tag"><span className="sun-mark">✳</span> CORE RUSH <span className="tag-divider">/</span> {selectedMap === 'harbor' ? s6.harborMap : s6.marketMap}</div>
        </section>
        {settingsOpen && <section className="settings-panel" aria-label={s6.settings}>
          <div className="settings-heading"><h2>{s6.accessibility}</h2><button className="text-button" onClick={() => setSettingsOpen(false)}>{s6.closeSettings}</button></div>
          <label className="settings-field">{s6.teamColors}
            <select value={teamColorMode} onChange={event => setTeamColorMode(event.target.value as TeamColorMode)}>
              <option value="standard">{s6.colorsStandard}</option><option value="deuteranopia">{s6.colorsDeuteranopia}</option><option value="tritanopia">{s6.colorsTritanopia}</option>
            </select>
          </label>
          <label className="settings-check"><input type="checkbox" checked={lowGraphics} onChange={event => setLowGraphics(event.target.checked)} />
            <span><b>{s6.lowGraphics}</b><small>{s6.lowGraphicsDescription}</small></span>
          </label>
          <label className="settings-check"><input type="checkbox" checked={soundEnabled} onChange={event => setSoundEnabled(event.target.checked)} />
            <span><b>{s6.sound}</b></span>
          </label>
        </section>}
        <section className="selection-panel">
          <div className="map-select">
            <div className="section-head"><div><span className="section-kicker">00 — {s6.mapSelection}</span><h2>{s6.mapSelection}</h2></div></div>
            <div className="map-options" role="group" aria-label={s6.mapSelection}>
              <button className={`map-option ${selectedMap === 'market' ? 'selected' : ''}`} aria-pressed={selectedMap === 'market'} onClick={() => setSelectedMap('market')}>
                <b>{s6.marketMap}</b><small>{s6.marketDescription}</small>
              </button>
              <button className={`map-option ${selectedMap === 'harbor' ? 'selected' : ''}`} aria-pressed={selectedMap === 'harbor'} onClick={() => setSelectedMap('harbor')}>
                <b>{s6.harborMap}</b><small>{s6.harborDescription}</small>
              </button>
            </div>
          </div>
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
          <section className="stage6-modes" aria-label={s6.tutorialTitle}>
            <div><b>{tutorialStatus === 'completed' ? s6.tutorialStatusCompleted : tutorialStatus === 'skipped' ? s6.tutorialStatusSkipped : s6.tutorialStatusNew}</b>
              <p>{s6.tutorialMove} {s6.tutorialFire} {s6.tutorialPrecisionTitle} · {s6.tutorialSkillTitle} · {s6.tutorialCoreTitle}</p></div>
            <div className="stage6-actions">
              <button className="secondary-button" onClick={() => startPractice('tutorial')}>{tutorialStatus === 'new' ? s6.startTutorial : s6.replayTutorial}</button>
              {tutorialStatus === 'new' && <button className="text-button" onClick={skipTutorial}>{s6.skipTutorial}</button>}
              <button className="secondary-button" onClick={() => startPractice('range')}>{s6.trainingRange}</button>
            </div>
          </section>
          {onlineAccess && <button className="text-button online-entry" onClick={() => { setNetworkError(null); setScreen('online'); }}>{text.online}</button>}
        </section>
        <footer className="home-footer">
          <span>© VOLTA CORE</span><span>{text.footer}</span><span>BUILD 0.1</span>
          <div className="home-legal-links">
            <button className="text-button" onClick={() => { setLegalReturnScreen('home'); setScreen('privacy'); }}>{text.privacy}</button>
            <button className="text-button" onClick={() => { setLegalReturnScreen('home'); setScreen('terms'); }}>{text.terms}</button>
          </div>
        </footer>
      </main>
    );
  }

  if (screen === 'online') {
    const errorText = networkError === 'session_expired'
      ? text.errorSession
      : networkError === 'ranked_level_required' ? text.rankedLevelRequired
        : networkError === 'ranked_party_rank_gap' ? text.rankedRankGap
          : networkError === 'ranked_cooldown'
            ? text.rankedCooldown.replace('{seconds}', String(Math.ceil((networkErrorRetryMs ?? 0) / 1000)))
      : networkError === 'connection_failed' || networkError === 'connection_timeout'
      ? text.errorConnection
      : ['room_unavailable', 'room_full'].includes(networkError ?? '')
        ? text.errorCodes : networkError ? text.errorGeneric : null;
    return (
      <main className="home-shell">
        <header className="topline">
          <button className="text-button" onClick={() => setScreen('home')}>← {text.back}</button>
          <div className="offline-pill"><i />{text.onlineLabel}</div>
          <button className="language-toggle" onClick={() => setLanguage(language === 'tr' ? 'en' : 'tr')}>{language.toUpperCase()} / {language === 'tr' ? 'EN' : 'TR'}</button>
        </header>
        <section className="hero-intro">
          <div className="eyebrow">{text.division} <span>CORE RUSH</span></div>
          <h1>{text.onlineTitle}<span className="title-dot">.</span></h1>
          <p>{text.onlineDesc}</p>
        </section>
        <section className="online-panel">
          <div className="match-details"><b>{accountProfile?.nickname}</b><small>{hero} · {text.selection}</small></div>
          <button className="primary-button" disabled={networkStatus === 'connecting'} onClick={() => joinOnline('create')}>{text.customRoom}<span className="button-arrow">↗</span></button>
          <div className="room-join-row">
            <label htmlFor="room-code">{text.roomCode}</label>
            <input id="room-code" inputMode="numeric" autoComplete="off" maxLength={6} value={roomCodeInput}
              onChange={event => setRoomCodeInput(event.target.value.replace(/\D/g, '').slice(0, 6))} />
            <button className="secondary-button" disabled={roomCodeInput.length !== 6 || networkStatus === 'connecting'} onClick={() => joinOnline('join')}>{text.join}</button>
          </div>
          <button className="primary-button" disabled={networkStatus === 'connecting'} onClick={() => joinOnline('casual')}>{text.casual}<span className="button-arrow">↗</span></button>
          <button className="secondary-button" disabled={networkStatus === 'connecting'} onClick={() => joinOnline('ranked')}>{text.ranked}<span className="button-arrow">↗</span></button>
          {networkStatus === 'connecting' && <p className="network-status" role="status">{text.connecting}</p>}
          {errorText && <p className="network-error" role="alert">{errorText}</p>}
        </section>
        <footer className="home-footer"><span>© VOLTA CORE</span><span>{text.footer}</span><span>BUILD 0.1</span></footer>
      </main>
    );
  }

  if (screen === 'lobby') {
    const statusLabel = networkStatus === 'connected' ? text.connected
      : networkStatus === 'reconnecting' ? text.reconnecting
        : networkStatus === 'connecting' ? text.connecting : text.disconnected;
    return (
      <main className="home-shell">
        <header className="topline">
          <span className="wordmark">V<span>·</span>C</span>
          <div className="offline-pill"><i />{statusLabel}</div>
          <button className="language-toggle" onClick={() => setLanguage(language === 'tr' ? 'en' : 'tr')}>{language.toUpperCase()} / {language === 'tr' ? 'EN' : 'TR'}</button>
        </header>
        <section className="hero-intro">
          <div className="eyebrow">{lobby?.mode === 'ranked' ? text.ranked : lobby?.mode === 'casual' ? text.casual : text.customRoom}</div>
          <h1>{text.lobby}<span className="title-dot">.</span></h1>
          <p>{lobby?.mode === 'casual' ? text.waiting : `${text.room}: ${roomCode ?? '------'}`}</p>
        </section>
        <section className="online-panel">
          {roomCode && <div className="room-code-display"><small>{text.roomCode}</small><strong>{roomCode}</strong></div>}
          {lobby?.mode === 'casual' && <p className="network-status">{text.wait}: {Math.ceil(lobby.waitMs / 1000)}s</p>}
          {lobby?.mode === 'ranked' && <p className="network-status">{text.rankedWait}: {Math.floor(lobby.waitMs / 1000)}s · {text.rankedEstimate}</p>}
          <h2>{text.players} · {lobby?.playerCount ?? 0}/6</h2>
          <div className="online-roster">{lobby?.roster.map(entry =>
            <div className="online-roster-entry" key={entry.id}><span>{entry.hero}</span><b>{entry.name}</b>
              {entry.isBot && <small>{text.bot}</small>}
              {!entry.connected && !entry.isBot && <small>{text.reconnecting}</small>}
            </div>)}</div>
          {lobby?.mode === 'custom' && lobby.owner &&
            <button className="primary-button" disabled={(lobby.playerCount ?? 0) < 2} onClick={() => networkRef.current?.startRoom()}>
              {text.startRoom}<span className="button-arrow">↗</span>
            </button>}
          <button className="text-button" onClick={exitOnline}>{text.leaveRoom}</button>
          {networkError && <p className="network-error" role="alert">{text.errorGeneric}</p>}
        </section>
        <footer className="home-footer"><span>© VOLTA CORE</span><span>{text.footer}</span><span>BUILD 0.1</span></footer>
      </main>
    );
  }

  if (!state || !player) return null;
  const gameMap = mapFor(state.mapId);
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
  const objectivePoint = coreKnown ? state.core : closestSite(player, state.mapId);
  const echoRevealed = state.players.filter(actor => actor.alive && actor.team !== player.team &&
    state.echoMarkers.some(marker => marker.ownerTeam === player.team && marker.reveal > 0 &&
      Math.hypot(actor.x - marker.x, actor.y - marker.y) <= BALANCE.echo.radius));
  const minimapEnemies = [...new Set([...visible, ...echoRevealed])];
  const bots = state.players.filter(actor => actor.isBot);
  const rosterEntries = networkRef.current ? state.players : bots;

  return (
    <main className="match-shell" data-revision={revision} data-team-colors={teamColorMode}>
      <div className="game-viewport" ref={canvasRef} />
      {(gameLoading || gameError) && (
        <div className={`game-load-status${gameError ? ' error' : ''}`} role={gameError ? 'alert' : 'status'}>
          {gameError ? `${text.errorGeneric} ${gameError}` : language === 'tr' ? 'OYUN YÜKLENİYOR' : 'LOADING GAME'}
        </div>
      )}
      {networkRef.current && networkStatus !== 'connected' && state.phase !== 'finished' &&
        <div className="network-match-status" role="status">
          {networkStatus === 'reconnecting' ? text.reconnecting : text.disconnected}
        </div>}
      <div className="match-vignette" />
      <header className="match-header">
        <button className="exit-button" onClick={() => {
          if (networkRef.current) exitOnline();
          else {
            if (state.trainingMode === 'tutorial' && tutorialStepIndex(state) < TUTORIAL_STEP_COUNT) skipTutorial();
            stateRef.current = null;
            setScreen('home');
          }
        }} aria-label={text.back}>←</button>
        <button className="fullscreen-button" onClick={() => void toggleFullscreen()} aria-label={s6.fullscreen} title={s6.fullscreen}>⛶</button>
        <div className="match-brand"><b>VOLTA<span>·</span>CORE</b><small>{networkRef.current ? text.onlineLabel : text.offline}</small></div>
        <div className="round-score"><div><span className="team-dot sun-dot" />{state.score.sun}</div><span className="score-separator">:</span><div>{state.score.moon}<span className="team-dot moon-dot" /></div><small>{text.round} {state.round}/5</small></div>
        <div className="round-clock">
          <span>{state.trainingMode === 'range' ? '∞' : state.phase === 'hero-select' ? `${Math.ceil(state.phaseTime)}s` : `${minutes}:${seconds}`}</span>
          <small>{state.trainingMode === 'tutorial' ? s6.tutorialTitle
            : state.trainingMode === 'range' ? s6.trainingRange
              : state.phase === 'hero-select' ? text.draft : state.phase === 'preparation' ? text.preparation : side}</small>
        </div>
        <div className="objective-chip"><small>{text.objective}</small><b>{objective}</b><span className="objective-pip" /></div>
      </header>

      <aside className="roster-panel"><span className="roster-title">{state.mapId === 'harbor' ? s6.harborMap : s6.marketMap} <i>·</i> {side}</span>{rosterEntries.map(actor => <div key={actor.id} className={`roster-entry ${actor.team === player.team ? 'ally' : ''}`}><span className="roster-glyph">{actor.hero.slice(0, 1)}</span><span>{actor.isBot ? actor.hero : actor.name}</span>{actor.isBot && <b>{text.bot}</b>}<i className={actor.alive ? 'alive' : 'down'} /></div>)}</aside>

      <aside className="mini-map" aria-label={state.mapId === 'harbor' ? s6.harborMap : s6.marketMap}>
        <div className="mini-map-label">{state.mapId === 'harbor' ? s6.harborMap : s6.marketMap} <span>· CORE RUSH</span></div>
        <svg viewBox={`0 0 ${mapWidth} ${gameMap.length}`} role="img" aria-label={state.mapId === 'harbor' ? s6.harborMap : s6.marketMap}>
          <rect width={mapWidth} height={gameMap.length} fill={state.mapId === 'harbor' ? '#33404a' : '#3f4a4a'} />
          {gameMap.flatMap((row, y) => [...row].flatMap((tile, x) => {
            if (tile === '#') return [<rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#202a34" />];
            if (tile === 'b') return [<rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#687a52" />];
            if (tile === 'A' || tile === 'B') return [<rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={tile === 'A' ? '#b69a5d' : '#a7794b'} />];
            return [];
          }))}
          {state.players.filter(actor => actor.alive && actor.team === player.team).map(actor =>
            <circle key={actor.id} cx={actor.x} cy={actor.y} r={actor.human ? 0.48 : 0.33} fill={actor.human ? '#ffc83d' : teamColorMode === 'tritanopia' ? '#42c89b' : '#52a9ff'} stroke="#17202c" strokeWidth=".12" />)}
          {minimapEnemies.map(actor => teamColorMode === 'standard'
            ? <circle key={actor.id} cx={actor.x} cy={actor.y} r=".36" fill="#ff625b" stroke="#17202c" strokeWidth=".12" />
            : <path key={actor.id} d={`M ${actor.x} ${actor.y - 0.48} L ${actor.x + 0.43} ${actor.y + 0.34} L ${actor.x - 0.43} ${actor.y + 0.34} Z`} fill="#f2a43a" stroke="#17202c" strokeWidth=".12" />)}
          {coreKnown && <path d={`M ${state.core.x} ${state.core.y - 0.48} L ${state.core.x + 0.42} ${state.core.y} L ${state.core.x} ${state.core.y + 0.48} L ${state.core.x - 0.42} ${state.core.y} Z`} fill="#ffc83d" stroke="#17202c" strokeWidth=".1" />}
        </svg>
      </aside>
      {state.notices.length > 0 && <aside className="kill-feed">{state.notices.map((notice, index) => <span key={`${notice}-${index}`}>{notice}</span>)}</aside>}

      <div className="objective-marker" style={{ left: `${Math.max(15, Math.min(85, 50 + (objectivePoint.x - player.x) * 2.5))}%` }}><span>◆</span><b>{state.core.status === 'planted' ? 'CORE' : 'A / B'}</b><i /></div>
      <div className="visibility-note">{visible.length ? `${visible.length} ${text.visible}` : text.cleanSight}</div>
      {fullscreenError && <div className="fullscreen-note" role="status">{fullscreenError}</div>}
      {state.trainingMode === 'tutorial' && <section className="training-coach" role="status" aria-live="polite">
        <div className="training-coach-head"><b>{s6.tutorialTitle}</b><span>{s6.tutorialStep} {Math.min(tutorialStepIndex(state) + 1, TUTORIAL_STEP_COUNT)} / {TUTORIAL_STEP_COUNT} · {s6.tutorialTimer} {Math.ceil(state.roundTime)}s</span></div>
        <h2>{tutorialStepIndex(state) === TUTORIAL_STEP_COUNT ? s6.tutorialDone : [
          s6.tutorialMoveTitle, s6.tutorialFireTitle, s6.tutorialPrecisionTitle, s6.tutorialSkillTitle, s6.tutorialCoreTitle,
        ][tutorialStepIndex(state)]}</h2>
        <p>{tutorialStepIndex(state) === TUTORIAL_STEP_COUNT ? s6.tutorialFinished : [
          s6.tutorialMove, s6.tutorialFire, s6.tutorialPrecision, s6.tutorialSkill, s6.tutorialCore,
        ][tutorialStepIndex(state)]}</p>
        <button className="text-button" onClick={() => {
          if (tutorialStepIndex(state) < TUTORIAL_STEP_COUNT) skipTutorial();
          stateRef.current = null;
          setScreen('home');
        }}>{s6.tutorialSkipMatch}</button>
      </section>}
      {state.trainingMode === 'range' && <section className="training-coach" role="status">
        <div className="training-coach-head"><b>{s6.trainingRange}</b><span>{s6.trainingTargets}: {state.players.filter(actor => actor.isBot && actor.team !== player.team).length}</span></div>
        <p>{s6.trainingInstructions}</p>
        <div className="training-coach-actions">
          <button className="text-button" onClick={() => startPractice('range')}>{s6.trainingReset}</button>
          <button className="text-button" onClick={() => { stateRef.current = null; setScreen('home'); }}>{s6.trainingExit}</button>
        </div>
      </section>}
      {window.matchMedia('(orientation: portrait)').matches && <div className="landscape-note">{s6.landscapeHint}</div>}

      {state.phase === 'preparation' && <div className="phase-toast"><span>{text.preparation}</span><b>{Math.ceil(state.phaseTime)}s</b></div>}
      {state.phase === 'round-result' && <div className="phase-toast round-toast"><span>{text.round} {state.round} · {state.roundWinner === player.team ? text.victory : text.defeat}</span><b>+</b></div>}
      {state.phase === 'hero-select' && <div className="draft-overlay">
        <section className="draft-card" aria-label={text.draft}>
          <header><div><small>{text.draft} · {state.mapId === 'harbor' ? s6.harborMap : s6.marketMap}</small><h2>{text.select}</h2></div><b>{Math.ceil(state.phaseTime)}s</b></header>
          <div className="draft-roster">{state.players.filter(actor => actor.team === player.team).map(actor =>
            <span key={actor.id} className={actor.human ? 'human-pick' : ''}>{actor.hero}{actor.isBot ? ` · ${text.bot}` : actor.human ? '' : ` · ${actor.name}`}</span>)}</div>
          <div className="draft-heroes">{heroes.map(item => <button key={item} className={player.hero === item ? 'selected' : ''} style={{ '--hero-color': heroCopy[item].color } as React.CSSProperties}
            onClick={() => {
              if (networkRef.current) networkRef.current.selectHero(item);
              else if (selectHero(state, item)) { setHero(item); setRevision(value => value + 1); }
            }}>
            <b>{item}</b><small>{heroCopy[item].role[language]}</small>
          </button>)}</div>
          <div className="draft-composition"><b>{text.composition}</b>
            {compositionWarnings.length === 0
              ? <span className="balanced-composition">{text.noWarnings}</span>
              : compositionWarnings.map(warning => <span key={warning}>{warningLabels[warning]}</span>)}
          </div>
          <div className="draft-suggestions"><b>{text.suggestions}</b>{Object.entries(BALANCE.compositions).map(([name, lineup]) =>
            <span key={name}>{name}: {lineup.join(' + ')}</span>)}</div>
          <button className="primary-button draft-confirm" onClick={() => {
            if (networkRef.current) networkRef.current.confirmHero();
            else { confirmHeroSelection(state); setRevision(value => value + 1); }
          }}>{text.lockPick}<span className="button-arrow">✓</span></button>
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

      {state.phase === 'finished' && <div className="result-overlay"><div className="result-card"><span className="result-kicker">{text.result} · CORE RUSH</span><div className="result-emblem">{state.winner === player.team ? '✦' : '◌'}</div><h2>{state.winner === player.team ? text.victory : text.defeat}</h2><p>{state.score.sun} <i>:</i> {state.score.moon} <span>· {state.round} {text.round}</span></p><div className="result-bots">{bots.map(bot => <span key={bot.id}>{bot.hero} <b>{text.bot}</b></span>)}</div>{networkRef.current
        ? <button className="primary-button" onClick={exitOnline}>{text.backOnline}</button>
        : <button className="primary-button" onClick={startMatch}>{text.restart}<span className="button-arrow">↻</span></button>}<button className="text-button" onClick={() => { networkRef.current?.leave(); networkRef.current = null; setScreen('home'); }}>{text.back}</button></div></div>}
    </main>
  );
}
