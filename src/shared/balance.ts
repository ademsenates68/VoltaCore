export const BALANCE = {
  tickRate: 30,
  round: {
    preparation: 6,
    duration: 60,
    plant: 3,
    defuse: 4,
    defuseCheckpoint: 2,
    coreFuse: 25,
    resultPause: 3,
    roundsToWin: 3,
    maxRounds: 5,
    bestOfSidesSwitchAfter: 2,
  },
  player: {
    radius: 0.28,
    vision: 9,
    precisionRadius: 0.112,
    precisionMultiplier: 1.3,
    bushRevealRadius: 2,
    shotRevealDuration: 2,
  },
  heroes: {
    KOR: { hp: 110, speed: 5, damage: 12, fireInterval: 0.18, range: 6, magazine: 20, reload: 1.4 },
    SIS: { hp: 100, speed: 4.6, damage: 22, fireInterval: 0.35, range: 8, magazine: 12, reload: 1.3 },
    KILIT: { hp: 120, speed: 4.4, damage: 11, fireInterval: 0.7, range: 4.5, magazine: 6, reload: 1.8, pellets: 5 },
  },
  echo: { warning: 1, reveal: 1.5, radius: 3 },
  core: { interactionRange: 1.2, pickupRange: 0.7 },
  skills: {
    korDash: { distance: 3, cooldown: 8 },
    korFlash: { range: 5, radius: 2, duration: 1.2, cooldown: 12 },
    sisSmoke: { range: 10, radius: 2, duration: 7, cooldown: 15 },
    sisToxic: { range: 8, radius: 1.8, duration: 4, damagePerSecond: 6, cooldown: 14, slow: 0.3 },
    sisBlackout: { range: 10, radius: 8, duration: 6 },
    kilitTrap: { limit: 2, triggerRange: 0.6, rootDuration: 1.5, cooldown: 8 },
    kilitWall: { length: 3, duration: 8, cooldown: 16 },
    kilitTurret: { range: 7, duration: 10, damage: 10, interval: 0.3, hp: 300 },
  },
  ultimateCost: { KOR: 6, SIS: 7, KILIT: 7 },
} as const;

export type Hero = keyof typeof BALANCE.heroes;
