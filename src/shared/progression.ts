export const RANK_TIERS = ['Çaylak', 'Acemi', 'Avcı', 'Usta', 'Şampiyon'] as const;
export const RANK_DIVISIONS = ['III', 'II', 'I'] as const;
export const RANK_POINTS_PER_DIVISION = 100;
export const RANKED_MMR_START = 1000;
export const RANKED_MMR_K = 32;
export const RANKED_MAX_TIER_DIFFERENCE = 2;
export const SEASON_RESET_FACTOR = 0.5;
export const MATCH_WIN_XP_REWARD = 100;
export const MATCH_LOSS_XP_REWARD = 60;
export const XP_PER_ACCOUNT_LEVEL = 300;
export const DAILY_QUEST_REWARD = 100;
export const MIN_HUMANS_FOR_ONLINE_REWARD = 2;
export const MASTERY_MATCH_POINTS = 10;
export const MASTERY_WIN_BONUS = 5;
export const MASTERY_BADGE_THRESHOLDS = [100, 300, 700] as const;
export const RANKED_ABANDON_COOLDOWN_BASE_MS = 30_000;
export const RANKED_ABANDON_COOLDOWN_MAX_MS = 600_000;

export type RankTier = typeof RANK_TIERS[number];
export type RankDivision = typeof RANK_DIVISIONS[number];
export type CosmeticKind = 'skin' | 'trail' | 'emote' | 'frame';
export type MasteryBadge = 'none' | 'bronze' | 'silver' | 'gold';

export interface RankPosition {
  tier: RankTier | 'Efsane';
  division: RankDivision | null;
  points: number;
  tierIndex: number;
}

export interface CosmeticItem {
  id: string;
  kind: CosmeticKind;
  price: number;
}

const HERO_COSMETICS = ['KOR', 'SIS', 'KILIT', 'ATMACA', 'DEMIR', 'UMAY', 'VEGA', 'BORA'];

export const COSMETIC_CATALOG: readonly CosmeticItem[] = [
  ...HERO_COSMETICS.flatMap(hero => [
    { id: `skin-${hero.toLowerCase()}-color-one`, kind: 'skin' as const, price: 800 },
    { id: `skin-${hero.toLowerCase()}-color-two`, kind: 'skin' as const, price: 1500 },
  ]),
  ...Array.from({ length: 4 }, (_, index) => ({
    id: `trail-${index + 1}`,
    kind: 'trail' as const,
    price: 500,
  })),
  ...Array.from({ length: 6 }, (_, index) => ({
    id: `emote-${index + 1}`,
    kind: 'emote' as const,
    price: 500,
  })),
  ...Array.from({ length: 4 }, (_, index) => ({
    id: `frame-${index + 1}`,
    kind: 'frame' as const,
    price: 600,
  })),
];

export const DAILY_QUESTS = [
  { id: 'complete-three', kind: 'matches', target: 3 },
  { id: 'win-two', kind: 'wins', target: 2 },
  { id: 'kill-five', kind: 'kills', target: 5 },
  { id: 'objective-two', kind: 'objectives', target: 2 },
  { id: 'echo-reveal-three', kind: 'echoReveals', target: 3 },
  { id: 'damage-500', kind: 'damage', target: 500 },
  { id: 'heal-300', kind: 'healing', target: 300 },
] as const;

export type DailyQuestId = typeof DAILY_QUESTS[number]['id'];

export function activeDailyQuestIds(date: Date = new Date()): DailyQuestId[] {
  const [year, month, day] = dailyQuestDay(date).split('-').map(Number);
  const dayNumber = Math.floor(Date.UTC(year!, month! - 1, day!) / 86_400_000);
  const start = ((dayNumber % DAILY_QUESTS.length) + DAILY_QUESTS.length) % DAILY_QUESTS.length;
  return Array.from({ length: 3 }, (_, index) =>
    DAILY_QUESTS[(start + index) % DAILY_QUESTS.length]!.id);
}

export function rankPosition(totalRp: number): RankPosition {
  const rp = Math.max(0, Math.floor(Number.isFinite(totalRp) ? totalRp : 0));
  if (rp >= RANK_TIERS.length * RANK_DIVISIONS.length * RANK_POINTS_PER_DIVISION) {
    return { tier: 'Efsane', division: null, points: rp - 1500, tierIndex: RANK_TIERS.length };
  }
  const tierIndex = Math.floor(rp / (RANK_DIVISIONS.length * RANK_POINTS_PER_DIVISION));
  const withinTier = rp % (RANK_DIVISIONS.length * RANK_POINTS_PER_DIVISION);
  const divisionIndex = Math.floor(withinTier / RANK_POINTS_PER_DIVISION);
  return {
    tier: RANK_TIERS[tierIndex]!,
    division: RANK_DIVISIONS[divisionIndex]!,
    points: withinTier % RANK_POINTS_PER_DIVISION,
    tierIndex,
  };
}

export function currentSeason(date: Date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function previousSeason(date: Date = new Date()): string {
  return currentSeason(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1)));
}

export function rankedAbandonCooldownMs(abandonCount: number): number {
  const count = Math.max(0, Math.floor(Number.isFinite(abandonCount) ? abandonCount : 0));
  if (count === 0) return 0;
  return Math.min(RANKED_ABANDON_COOLDOWN_MAX_MS,
    RANKED_ABANDON_COOLDOWN_BASE_MS * 2 ** (count - 1));
}

export function resetSeasonRp(totalRp: number): number {
  return Math.floor(Math.max(0, totalRp) * SEASON_RESET_FACTOR);
}

export function rankedRpDelta(input: {
  won: boolean;
  mvp: boolean;
  abandoned: boolean;
}): number {
  return (input.abandoned ? -30 : input.won ? 25 : -18) + (input.mvp ? 5 : 0);
}

export function applyRankedRp(totalRp: number, delta: number): number {
  const rp = Math.max(0, Math.floor(Number.isFinite(totalRp) ? totalRp : 0));
  const divisionIndex = Math.floor(rp / RANK_POINTS_PER_DIVISION);
  const points = rp % RANK_POINTS_PER_DIVISION;
  const nextPoints = points + Math.trunc(delta);
  if (nextPoints < 0) {
    return divisionIndex === 0 ? 0 : (divisionIndex - 1) * RANK_POINTS_PER_DIVISION + 75;
  }
  return divisionIndex * RANK_POINTS_PER_DIVISION + nextPoints;
}

export function eloExpectedScore(playerMmr: number, opponentAverageMmr: number): number {
  return 1 / (1 + 10 ** ((opponentAverageMmr - playerMmr) / 400));
}

export function updateEloMmr(playerMmr: number, opponentAverageMmr: number, score: 0 | 1): number {
  const expected = eloExpectedScore(playerMmr, opponentAverageMmr);
  return Math.max(0, Math.round(playerMmr + RANKED_MMR_K * (score - expected)));
}

export function accountLevel(experience: number): number {
  return Math.max(1, Math.floor(Math.max(0, experience) / XP_PER_ACCOUNT_LEVEL) + 1);
}

export function onlineMatchXpReward(input: { humanCount: number; won: boolean }): number {
  if (input.humanCount < MIN_HUMANS_FOR_ONLINE_REWARD) return 0;
  return input.won ? MATCH_WIN_XP_REWARD : MATCH_LOSS_XP_REWARD;
}

export function masteryBadge(points: number): MasteryBadge {
  if (points >= MASTERY_BADGE_THRESHOLDS[2]) return 'gold';
  if (points >= MASTERY_BADGE_THRESHOLDS[1]) return 'silver';
  if (points >= MASTERY_BADGE_THRESHOLDS[0]) return 'bronze';
  return 'none';
}

export function dailyQuestDay(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: 'year' | 'month' | 'day') =>
    parts.find(value => value.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function onlineMatchCoinReward(input: {
  mode: 'casual' | 'ranked' | 'custom' | 'offline';
  humanCount: number;
  won: boolean;
}): number {
  if (input.mode === 'offline' || input.humanCount < MIN_HUMANS_FOR_ONLINE_REWARD) return 0;
  return input.won ? 50 : 30;
}

export function withinRankLimit(tierIndexes: readonly number[]): boolean {
  return tierIndexes.length > 0 &&
    Math.max(...tierIndexes) - Math.min(...tierIndexes) <= RANKED_MAX_TIER_DIFFERENCE;
}

export function validIdempotencyKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9:_-]{1,128}$/.test(value);
}
