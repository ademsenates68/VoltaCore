import { createHash } from 'node:crypto';
import {
  FieldValue,
  Timestamp,
  type Firestore,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';
import {
  COSMETIC_CATALOG,
  DAILY_QUESTS,
  DAILY_QUEST_REWARD,
  MASTERY_MATCH_POINTS,
  MASTERY_WIN_BONUS,
  rankedAbandonCooldownMs,
  RANKED_MMR_START,
  activeDailyQuestIds,
  accountLevel,
  applyRankedRp,
  currentSeason,
  dailyQuestDay,
  masteryBadge,
  onlineMatchXpReward,
  rankPosition,
  rankedRpDelta,
  resetSeasonRp,
  updateEloMmr,
  validIdempotencyKey,
  onlineMatchCoinReward,
  type DailyQuestId,
} from './progression';

export type MatchMode = 'casual' | 'ranked' | 'custom';
export type MatchTeam = 'sun' | 'moon';

export interface MatchParticipant {
  uid: string;
  team: MatchTeam;
  hero?: string;
  abandoned?: boolean;
  stats?: {
    kills?: number;
    objectives?: number;
    echoReveals?: number;
    damage?: number;
    healing?: number;
  };
}

export interface OnlineMatchResult {
  matchId: string;
  mode: MatchMode;
  score: { sun: number; moon: number };
  participants: MatchParticipant[];
  mvpUid?: string;
}

export interface RankedProgress {
  accountLevel: number;
  totalRp: number;
  mmr: number;
  seasonId: string;
  tierIndex: number;
  rankedCooldownUntil: number;
}

function ledgerId(uid: string, key: string): string {
  return createHash('sha256').update(`${uid}:${key}`).digest('hex');
}

function dayId(date: Date): string {
  return dailyQuestDay(date);
}

function questProgress(
  existing: Record<string, unknown> | undefined,
  activeQuestIds: readonly DailyQuestId[],
  won: boolean,
  stats: MatchParticipant['stats'],
): { progress: Record<string, number>; claimed: Record<string, boolean> } {
  const rawProgress = existing?.progress;
  const rawClaimed = existing?.claimed;
  const progress: Record<string, number> = {};
  const claimed: Record<string, boolean> = {};
  const increments = {
    matches: 1,
    wins: won ? 1 : 0,
    kills: Math.max(0, Math.floor(stats?.kills ?? 0)),
    objectives: Math.max(0, Math.floor(stats?.objectives ?? 0)),
    echoReveals: Math.max(0, Math.floor(stats?.echoReveals ?? 0)),
    damage: Math.max(0, Math.floor(stats?.damage ?? 0)),
    healing: Math.max(0, Math.floor(stats?.healing ?? 0)),
  };
  for (const quest of DAILY_QUESTS.filter(item => activeQuestIds.includes(item.id))) {
    const prior = typeof rawProgress === 'object' && rawProgress !== null
      ? Number((rawProgress as Record<string, unknown>)[quest.id] ?? 0) : 0;
    progress[quest.id] = Math.min(quest.target,
      Math.max(0, Number.isFinite(prior) ? prior : 0) + increments[quest.kind]);
    claimed[quest.id] = typeof rawClaimed === 'object' && rawClaimed !== null
      ? (rawClaimed as Record<string, unknown>)[quest.id] === true : false;
  }
  return { progress, claimed };
}

function activeQuestIdsFor(date: Date, stored: unknown): DailyQuestId[] {
  if (Array.isArray(stored)) {
    const valid = stored.filter((id): id is DailyQuestId =>
      DAILY_QUESTS.some(quest => quest.id === id));
    if (valid.length === 3 && new Set(valid).size === 3) return valid;
  }
  return activeDailyQuestIds(date);
}

export async function getRankedProgress(db: Firestore, uid: string, now = new Date()): Promise<RankedProgress> {
  const profileRef = db.collection('profiles').doc(uid);
  const rankRef = db.collection('rankedProfiles').doc(uid);
  const seasonId = currentSeason(now);
  return db.runTransaction(async transaction => {
    const [profile, ranked] = await Promise.all([
      transaction.get(profileRef),
      transaction.get(rankRef),
    ]);
    if (!profile.exists) throw new Error('progression_profile_missing');
    const experience = Math.max(0, Number(profile.get('experience') ?? 0));
    const previousSeason = String(ranked.get('seasonId') ?? seasonId);
    const previousRp = Math.max(0, Number(ranked.get('totalRp') ?? 0));
    const totalRp = previousSeason === seasonId ? previousRp : resetSeasonRp(previousRp);
    const mmr = Math.max(0, Math.floor(Number(ranked.get('mmr') ?? RANKED_MMR_START)));
    const cooldown = ranked.get('cooldownUntil');
    const rankedCooldownUntil = cooldown instanceof Timestamp ? cooldown.toMillis() : 0;
    if (!ranked.exists || previousSeason !== seasonId) {
      transaction.set(rankRef, {
        totalRp,
        mmr,
        seasonId,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }
    return {
      accountLevel: Math.max(1, Math.floor(Number(profile.get('accountLevel') ?? accountLevel(experience)))),
      totalRp,
      mmr,
      seasonId,
      tierIndex: rankPosition(totalRp).tierIndex,
      rankedCooldownUntil,
    };
  });
}

export async function recordOnlineMatch(db: Firestore, input: OnlineMatchResult, now = new Date()): Promise<void> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(input.matchId)) throw new Error('invalid_match_id');
  if (new Set(input.participants.map(participant => participant.uid)).size !== input.participants.length) {
    throw new Error('duplicate_match_participant');
  }
  if (input.participants.length < 2) return;
  if (input.mode === 'ranked' && input.participants.length !== 6) throw new Error('ranked_requires_six_humans');
  const seasonId = currentSeason(now);
  const day = dayId(now);
  const wonTeam: MatchTeam = input.score.sun === input.score.moon
    ? 'sun' : input.score.sun > input.score.moon ? 'sun' : 'moon';
  const resultRef = db.collection('matchResults').doc(input.matchId);
  const participantRefs = input.participants.map(participant => ({
    participant,
    profile: db.collection('profiles').doc(participant.uid),
    ranked: db.collection('rankedProfiles').doc(participant.uid),
    wallet: db.collection('wallets').doc(participant.uid),
    history: db.collection('users').doc(participant.uid).collection('matchHistory').doc(input.matchId),
    quests: db.collection('quests').doc(participant.uid).collection('days').doc(day),
    mastery: participant.hero
      ? db.collection('users').doc(participant.uid).collection('mastery').doc(participant.hero)
      : undefined,
    ledger: db.collection('economyLedger').doc(ledgerId(participant.uid, `match:${input.matchId}`)),
    leaderboard: db.collection('leaderboards').doc(seasonId).collection('entries').doc(participant.uid),
  }));
  await db.runTransaction(async transaction => {
    if ((await transaction.get(resultRef)).exists) return;
    const snapshots = await Promise.all(participantRefs.map(async refs => ({
      ...refs,
      profileSnapshot: await transaction.get(refs.profile),
      rankedSnapshot: await transaction.get(refs.ranked),
      walletSnapshot: await transaction.get(refs.wallet),
      historySnapshot: await transaction.get(refs.history),
      questSnapshot: await transaction.get(refs.quests),
      masterySnapshot: refs.mastery ? await transaction.get(refs.mastery) : undefined,
      ledgerSnapshot: await transaction.get(refs.ledger),
    })));
    if (snapshots.some(entry => !entry.profileSnapshot.exists)) throw new Error('progression_profile_missing');
    if (snapshots.some(entry => entry.ledgerSnapshot.exists)) throw new Error('match_ledger_conflict');

    const rankInputs = snapshots.map(entry => {
      const oldSeason = String(entry.rankedSnapshot.get('seasonId') ?? seasonId);
      const oldRp = Math.max(0, Number(entry.rankedSnapshot.get('totalRp') ?? 0));
      const totalRp = oldSeason === seasonId ? oldRp : resetSeasonRp(oldRp);
      return {
        totalRp,
        mmr: Math.max(0, Math.floor(Number(entry.rankedSnapshot.get('mmr') ?? RANKED_MMR_START))),
        abandonCount: Math.max(0, Math.floor(Number(entry.rankedSnapshot.get('abandonCount') ?? 0))),
      };
    });
    const teamAverage: Record<MatchTeam, number> = { sun: 0, moon: 0 };
    for (const team of ['sun', 'moon'] as const) {
      const teamIndexes = input.participants
        .map((participant, index) => participant.team === team ? index : -1)
        .filter(index => index >= 0);
      teamAverage[team] = teamIndexes.reduce((sum, index) => sum + rankInputs[index]!.mmr, 0) /
        Math.max(1, teamIndexes.length);
    }

    for (const [index, entry] of snapshots.entries()) {
      const participant = entry.participant;
      const won = participant.team === wonTeam;
      const coinReward = onlineMatchCoinReward({ mode: input.mode, humanCount: snapshots.length, won });
      const existingCoins = Math.max(0, Math.floor(Number(entry.walletSnapshot.get('coins') ?? 0)));
      const experience = Math.max(0, Number(entry.profileSnapshot.get('experience') ?? 0)) +
        onlineMatchXpReward({ humanCount: snapshots.length, won });
      const activeQuestIds = activeQuestIdsFor(now, entry.questSnapshot.get('activeQuestIds'));
      const quests = questProgress(entry.questSnapshot.data(), activeQuestIds, won, participant.stats);
      const nextRp = input.mode === 'ranked'
        ? applyRankedRp(rankInputs[index]!.totalRp, rankedRpDelta({
          won,
          mvp: input.mvpUid === participant.uid,
          abandoned: participant.abandoned === true,
        }))
        : rankInputs[index]!.totalRp;
      const nextMmr = input.mode === 'ranked'
        ? updateEloMmr(rankInputs[index]!.mmr, teamAverage[participant.team === 'sun' ? 'moon' : 'sun'], won ? 1 : 0)
        : rankInputs[index]!.mmr;
      const abandonCount = input.mode === 'ranked' && participant.abandoned
        ? rankInputs[index]!.abandonCount + 1
        : rankInputs[index]!.abandonCount;
      const cooldownUntil = input.mode === 'ranked' && participant.abandoned
        ? Timestamp.fromDate(new Date(now.getTime() + rankedAbandonCooldownMs(abandonCount)))
        : undefined;
      const rank = rankPosition(nextRp);
      transaction.set(entry.profile, {
        experience,
        accountLevel: accountLevel(experience),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(entry.ranked, {
        totalRp: nextRp,
        mmr: nextMmr,
        seasonId,
        ...(cooldownUntil ? { abandonCount, cooldownUntil } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(entry.wallet, {
        coins: existingCoins + coinReward,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(entry.history, {
        matchId: input.matchId,
        result: won ? 'win' : 'loss',
        score: input.score,
        mode: input.mode,
        participantUids: input.participants.map(item => item.uid),
        completedAt: FieldValue.serverTimestamp(),
      });
      transaction.set(entry.quests, {
        day,
        activeQuestIds,
        progress: quests.progress,
        claimed: quests.claimed,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      if (entry.mastery && entry.masterySnapshot) {
        const masteryPoints = Math.max(0, Number(entry.masterySnapshot.get('points') ?? 0)) +
          MASTERY_MATCH_POINTS + (won ? MASTERY_WIN_BONUS : 0);
        transaction.set(entry.mastery, {
          points: masteryPoints,
          badge: masteryBadge(masteryPoints),
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      if (input.mode === 'ranked') {
        const nickname = String(entry.profileSnapshot.get('nickname') ?? '');
        transaction.set(entry.leaderboard, {
          uid: participant.uid,
          nickname,
          totalRp: nextRp,
          rank: rank.tier,
          division: rank.division,
          points: rank.points,
          seasonId,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      transaction.create(entry.ledger, {
        uid: participant.uid,
        operation: 'match-result',
        idempotencyKey: `match:${input.matchId}`,
        matchId: input.matchId,
        coins: coinReward,
        rp: input.mode === 'ranked' ? nextRp - rankInputs[index]!.totalRp : 0,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    transaction.create(resultRef, {
      matchId: input.matchId,
      mode: input.mode,
      score: input.score,
      winner: wonTeam,
      participantUids: input.participants.map(item => item.uid),
      seasonId,
      completedAt: Timestamp.fromDate(now),
    });
  });
}

export async function claimDailyQuest(
  db: Firestore,
  uid: string,
  questId: DailyQuestId,
  idempotencyKey: string,
  now = new Date(),
): Promise<{ coins: number; alreadyClaimed: boolean }> {
  if (!validIdempotencyKey(idempotencyKey)) throw new Error('invalid_idempotency_key');
  const quest = DAILY_QUESTS.find(item => item.id === questId);
  if (!quest) throw new Error('invalid_daily_quest');
  const day = dayId(now);
  const ledgerRef = db.collection('economyLedger').doc(ledgerId(uid, idempotencyKey));
  const walletRef = db.collection('wallets').doc(uid);
  const questRef = db.collection('quests').doc(uid).collection('days').doc(day);
  return db.runTransaction(async transaction => {
    const [ledger, wallet, questSnapshot] = await Promise.all([
      transaction.get(ledgerRef), transaction.get(walletRef), transaction.get(questRef),
    ]);
    if (ledger.exists) {
      if (ledger.get('operation') !== 'quest-claim' || ledger.get('questId') !== questId) {
        throw new Error('idempotency_key_conflict');
      }
      return { coins: Math.max(0, Number(wallet.get('coins') ?? 0)), alreadyClaimed: true };
    }
    const activeQuestIds = activeQuestIdsFor(now, questSnapshot.get('activeQuestIds'));
    if (!activeQuestIds.includes(questId)) throw new Error('quest_not_active');
    const progress = questSnapshot.get(`progress.${questId}`);
    const claimed = questSnapshot.get(`claimed.${questId}`) === true;
    if (claimed || Number(progress ?? 0) < quest.target) throw new Error('quest_not_claimable');
    const coins = Math.max(0, Math.floor(Number(wallet.get('coins') ?? 0))) + DAILY_QUEST_REWARD;
    transaction.set(walletRef, { coins, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    transaction.set(questRef, { claimed: { [questId]: true }, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    transaction.create(ledgerRef, {
      uid,
      operation: 'quest-claim',
      idempotencyKey,
      questId,
      coins: DAILY_QUEST_REWARD,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { coins, alreadyClaimed: false };
  });
}

export async function rerollDailyQuest(
  db: Firestore,
  uid: string,
  questId: DailyQuestId,
  now = new Date(),
): Promise<{ questId: DailyQuestId; replacementId: DailyQuestId }> {
  const questRef = db.collection('quests').doc(uid).collection('days').doc(dayId(now));
  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(questRef);
    const activeQuestIds = activeQuestIdsFor(now, snapshot.get('activeQuestIds'));
    if (!activeQuestIds.includes(questId)) throw new Error('quest_not_active');
    if (snapshot.get('rerollUsed') === true) throw new Error('quest_reroll_used');
    if (snapshot.get(`claimed.${questId}`) === true) throw new Error('quest_already_claimed');
    const replacement = DAILY_QUESTS.find(quest => !activeQuestIds.includes(quest.id));
    if (!replacement) throw new Error('quest_reroll_unavailable');
    const progress = snapshot.get('progress');
    const claimed = snapshot.get('claimed');
    const nextProgress = typeof progress === 'object' && progress !== null
      ? { ...(progress as Record<string, unknown>) } : {};
    const nextClaimed = typeof claimed === 'object' && claimed !== null
      ? { ...(claimed as Record<string, unknown>) } : {};
    delete nextProgress[questId];
    delete nextClaimed[questId];
    nextProgress[replacement.id] = 0;
    nextClaimed[replacement.id] = false;
    transaction.set(questRef, {
      day: dayId(now),
      activeQuestIds: activeQuestIds.map(id => id === questId ? replacement.id : id),
      progress: nextProgress,
      claimed: nextClaimed,
      rerollUsed: true,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return { questId, replacementId: replacement.id };
  });
}

export async function purchaseCosmetic(
  db: Firestore,
  uid: string,
  itemId: string,
  idempotencyKey: string,
): Promise<{ coins: number; itemId: string; alreadyPurchased: boolean }> {
  if (!validIdempotencyKey(idempotencyKey)) throw new Error('invalid_idempotency_key');
  const item = COSMETIC_CATALOG.find(candidate => candidate.id === itemId);
  if (!item) throw new Error('invalid_cosmetic');
  const ledgerRef = db.collection('economyLedger').doc(ledgerId(uid, idempotencyKey));
  const walletRef = db.collection('wallets').doc(uid);
  const inventoryRef = db.collection('inventory').doc(uid);
  return db.runTransaction(async transaction => {
    const [ledger, wallet, inventory] = await Promise.all([
      transaction.get(ledgerRef), transaction.get(walletRef), transaction.get(inventoryRef),
    ]);
    if (ledger.exists) {
      if (ledger.get('operation') !== 'cosmetic-purchase' || ledger.get('itemId') !== itemId) {
        throw new Error('idempotency_key_conflict');
      }
      return {
        coins: Math.max(0, Number(wallet.get('coins') ?? 0)),
        itemId,
        alreadyPurchased: true,
      };
    }
    const items = Array.isArray(inventory.get('items'))
      ? (inventory.get('items') as unknown[]).filter((entry): entry is string => typeof entry === 'string') : [];
    if (items.includes(itemId)) throw new Error('cosmetic_already_owned');
    const balance = Math.max(0, Math.floor(Number(wallet.get('coins') ?? 0)));
    if (balance < item.price) throw new Error('insufficient_coins');
    const coins = balance - item.price;
    transaction.set(walletRef, { coins, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    transaction.set(inventoryRef, { items: [...items, itemId], updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    transaction.create(ledgerRef, {
      uid,
      operation: 'cosmetic-purchase',
      idempotencyKey,
      itemId,
      coins: -item.price,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { coins, itemId, alreadyPurchased: false };
  });
}

export async function progressionSummary(db: Firestore, uid: string, now = new Date()) {
  const progress = await getRankedProgress(db, uid, now);
  const day = dayId(now);
  const [wallet, questSnapshot, inventory, mastery, seasonRewards] = await Promise.all([
    db.collection('wallets').doc(uid).get(),
    db.collection('quests').doc(uid).collection('days').doc(day).get(),
    db.collection('inventory').doc(uid).get(),
    db.collection('users').doc(uid).collection('mastery').get(),
    db.collection('users').doc(uid).collection('seasonRewards').get(),
  ]);
  const rank = rankPosition(progress.totalRp);
  const activeQuestIds = activeQuestIdsFor(now, questSnapshot.get('activeQuestIds'));
  return {
    accountLevel: progress.accountLevel,
    totalRp: progress.totalRp,
    seasonId: progress.seasonId,
    tierIndex: progress.tierIndex,
    rank,
    coins: Math.max(0, Number(wallet.get('coins') ?? 0)),
    rerollUsed: questSnapshot.get('rerollUsed') === true,
    quests: DAILY_QUESTS.filter(quest => activeQuestIds.includes(quest.id)).map(quest => ({
      id: quest.id,
      target: quest.target,
      progress: Math.max(0, Number(questSnapshot.get(`progress.${quest.id}`) ?? 0)),
      claimed: questSnapshot.get(`claimed.${quest.id}`) === true,
      reward: DAILY_QUEST_REWARD,
    })),
    cosmetics: COSMETIC_CATALOG,
    inventory: Array.isArray(inventory.get('items')) ? inventory.get('items') : [],
    mastery: mastery.docs.map(document => ({
      hero: document.id,
      points: Math.max(0, Number(document.get('points') ?? 0)),
      badge: masteryBadge(Math.max(0, Number(document.get('points') ?? 0))),
    })),
    seasonRewards: seasonRewards.docs.map(document => ({
      seasonId: document.id,
      cosmeticId: String(document.get('cosmeticId') ?? ''),
      rank: String(document.get('rank') ?? ''),
    })),
  };
}

export async function awardSeasonRewards(db: Firestore, seasonId: string): Promise<number> {
  if (!/^\d{4}-\d{2}$/.test(seasonId)) throw new Error('invalid_season_id');
  const entries = db.collection('leaderboards').doc(seasonId).collection('entries');
  let cursor: QueryDocumentSnapshot | undefined;
  let awardedCount = 0;
  while (true) {
    const baseQuery = entries.orderBy('totalRp', 'desc').limit(400);
    const page = await (cursor ? baseQuery.startAfter(cursor) : baseQuery).get();
    for (const entry of page.docs) {
      const uid = entry.id;
      const totalRp = Math.max(0, Number(entry.get('totalRp') ?? 0));
      const rank = rankPosition(totalRp);
      const cosmeticId = `season-frame-${seasonId}-tier-${rank.tierIndex}`;
      const rewardRef = db.collection('users').doc(uid).collection('seasonRewards').doc(seasonId);
      const ledgerRef = db.collection('economyLedger').doc(ledgerId(uid, `season-reward:${seasonId}`));
      const created = await db.runTransaction(async transaction => {
        const [reward, ledger] = await Promise.all([
          transaction.get(rewardRef),
          transaction.get(ledgerRef),
        ]);
        if (reward.exists || ledger.exists) return false;
        transaction.create(rewardRef, {
          seasonId,
          cosmeticId,
          rank: rank.tier,
          totalRp,
          awardedAt: FieldValue.serverTimestamp(),
        });
        transaction.create(ledgerRef, {
          uid,
          operation: 'season-reward',
          idempotencyKey: `season-reward:${seasonId}`,
          itemId: cosmeticId,
          createdAt: FieldValue.serverTimestamp(),
        });
        return true;
      });
      if (created) awardedCount++;
    }
    if (page.size < 400) break;
    cursor = page.docs[page.docs.length - 1];
  }
  return awardedCount;
}

export async function seasonLeaderboard(db: Firestore, now = new Date()) {
  const seasonId = currentSeason(now);
  const entries = await db.collection('leaderboards').doc(seasonId).collection('entries')
    .orderBy('totalRp', 'desc').limit(50).get();
  return {
    seasonId,
    entries: entries.docs.map(document => ({
      nickname: String(document.get('nickname') ?? ''),
      totalRp: Math.max(0, Number(document.get('totalRp') ?? 0)),
      rank: String(document.get('rank') ?? ''),
      division: typeof document.get('division') === 'string' ? document.get('division') : null,
      points: Math.max(0, Number(document.get('points') ?? 0)),
    })),
  };
}
