import { describe, expect, it } from 'vitest';
import {
  COSMETIC_CATALOG,
  DAILY_QUESTS,
  activeDailyQuestIds,
  accountLevel,
  applyRankedRp,
  currentSeason,
  dailyQuestDay,
  eloExpectedScore,
  masteryBadge,
  onlineMatchCoinReward,
  onlineMatchXpReward,
  rankPosition,
  rankedRpDelta,
  rankedAbandonCooldownMs,
  resetSeasonRp,
  previousSeason,
  updateEloMmr,
  withinRankLimit,
} from '../src/shared/progression';

describe('ranked progression rules', () => {
  it('maps RP through divisions and the open-ended Efsane rank without negative rank points', () => {
    expect(rankPosition(0)).toMatchObject({ tier: 'Çaylak', division: 'III', points: 0 });
    expect(rankPosition(299)).toMatchObject({ tier: 'Çaylak', division: 'I', points: 99 });
    expect(rankPosition(300)).toMatchObject({ tier: 'Acemi', division: 'III', points: 0 });
    expect(rankPosition(-18)).toMatchObject({ tier: 'Çaylak', division: 'III', points: 0 });
    expect(rankPosition(1500)).toMatchObject({ tier: 'Efsane', division: null, points: 0 });
    expect(rankPosition(1542)).toMatchObject({ tier: 'Efsane', points: 42 });
  });

  it('applies win, loss, MVP and abandonment RP, floored at zero', () => {
    expect(rankedRpDelta({ won: true, mvp: false, abandoned: false })).toBe(25);
    expect(rankedRpDelta({ won: false, mvp: true, abandoned: false })).toBe(-13);
    expect(rankedRpDelta({ won: false, mvp: false, abandoned: true })).toBe(-30);
    expect(applyRankedRp(10, -30)).toBe(0);
    expect(applyRankedRp(100, 25)).toBe(125);
    expect(applyRankedRp(100, -18)).toBe(75);
    expect(applyRankedRp(99, 25)).toBe(124);
  });

  it('uses server season reset and UTC month boundaries', () => {
    expect(resetSeasonRp(101)).toBe(50);
    expect(resetSeasonRp(0)).toBe(0);
    expect(currentSeason(new Date('2027-01-31T23:59:59-08:00'))).toBe('2027-02');
    expect(previousSeason(new Date('2027-01-01T00:05:00Z'))).toBe('2026-12');
  });

  it('updates hidden MMR with Elo and levels only from accumulated server XP', () => {
    expect(eloExpectedScore(1000, 1000)).toBe(0.5);
    expect(updateEloMmr(1000, 1000, 1)).toBe(1016);
    expect(updateEloMmr(1000, 1000, 0)).toBe(984);
    expect(accountLevel(299)).toBe(1);
    expect(accountLevel(300)).toBe(2);
    expect(accountLevel(1199)).toBe(4);
    expect(accountLevel(1200)).toBe(5);
    expect(onlineMatchXpReward({ humanCount: 2, won: true })).toBe(100);
    expect(onlineMatchXpReward({ humanCount: 2, won: false })).toBe(60);
    expect(onlineMatchXpReward({ humanCount: 1, won: true })).toBe(0);
    expect(masteryBadge(99)).toBe('none');
    expect(masteryBadge(100)).toBe('bronze');
    expect(masteryBadge(300)).toBe('silver');
    expect(masteryBadge(700)).toBe('gold');
    expect(rankedAbandonCooldownMs(0)).toBe(0);
    expect(rankedAbandonCooldownMs(1)).toBe(30_000);
    expect(rankedAbandonCooldownMs(2)).toBe(60_000);
    expect(rankedAbandonCooldownMs(20)).toBe(600_000);
  });

  it('uses the Istanbul daily reset and the specified cosmetic catalog range', () => {
    expect(dailyQuestDay(new Date('2027-01-31T20:59:59Z'))).toBe('2027-01-31');
    expect(dailyQuestDay(new Date('2027-01-31T21:00:00Z'))).toBe('2027-02-01');
    const activeQuests = activeDailyQuestIds(new Date('2027-01-02T21:00:00Z'));
    expect(DAILY_QUESTS).toHaveLength(7);
    expect(activeQuests).toHaveLength(3);
    expect(new Set(activeQuests).size).toBe(3);
    expect(COSMETIC_CATALOG).toHaveLength(30);
    expect(COSMETIC_CATALOG.filter(item => item.kind === 'skin')).toHaveLength(16);
    expect(COSMETIC_CATALOG.filter(item => item.kind === 'trail')).toHaveLength(4);
    expect(COSMETIC_CATALOG.filter(item => item.kind === 'emote')).toHaveLength(6);
    expect(COSMETIC_CATALOG.filter(item => item.kind === 'frame')).toHaveLength(4);
    expect(Math.min(...COSMETIC_CATALOG.map(item => item.price))).toBe(500);
    expect(Math.max(...COSMETIC_CATALOG.map(item => item.price))).toBe(1500);
  });

  it('gates Coins to online matches with at least two human players and caps party rank spread', () => {
    expect(onlineMatchCoinReward({ mode: 'casual', humanCount: 2, won: true })).toBe(50);
    expect(onlineMatchCoinReward({ mode: 'ranked', humanCount: 2, won: false })).toBe(30);
    expect(onlineMatchCoinReward({ mode: 'custom', humanCount: 1, won: true })).toBe(0);
    expect(onlineMatchCoinReward({ mode: 'offline', humanCount: 6, won: true })).toBe(0);
    expect(withinRankLimit([1, 3])).toBe(true);
    expect(withinRankLimit([1, 4])).toBe(false);
  });
});
