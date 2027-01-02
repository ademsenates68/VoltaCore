import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  connectAuthEmulator,
  inMemoryPersistence,
  initializeAuth,
  signInAnonymously,
  type Auth,
} from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { getApps, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { deleteApp as deleteAdminApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { WebSocket } from 'ws';
import { createGameServer } from '../server/game-server';
import type { ServerMessage } from '../src/shared/network';
import { persistMatchHistory, verifyOnlineIdentity } from '../server/firebase-admin';
import { currentSeason, dailyQuestDay } from '../src/shared/progression';
import { awardSeasonRewards } from '../src/shared/progression-store';

const emulatorAvailable = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const projectId = 'demo-volta-core';

interface TestIdentity {
  app: ReturnType<typeof initializeApp>;
  auth: Auth;
  functions: Functions;
  uid: string;
}

async function createIdentity(name: string): Promise<TestIdentity> {
  const app = initializeApp({
    apiKey: 'demo-api-key',
    authDomain: 'localhost',
    projectId,
    appId: `1:123456789:web:${name}`,
  }, `integration-${name}`);
  const auth = initializeAuth(app, { persistence: inMemoryPersistence });
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const identity = await signInAnonymously(auth);
  const functions = getFunctions(app, 'us-central1');
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  return { app, auth, functions, uid: identity.user.uid };
}

async function call<T>(identity: TestIdentity, data: Record<string, unknown>): Promise<T> {
  const result = await httpsCallable<Record<string, unknown>, T>(identity.functions, 'accountAction')(data);
  return result.data;
}

async function callProgression<T>(identity: TestIdentity, data: Record<string, unknown>): Promise<T> {
  const result = await httpsCallable<Record<string, unknown>, T>(identity.functions, 'progressionAction')(data);
  return result.data;
}

async function prepareAccount(identity: TestIdentity, nickname: string): Promise<void> {
  await call(identity, { action: 'initialize' });
  await call(identity, { action: 'acceptPolicies', policyVersion: '1', ageConfirmed: true });
  await call(identity, { action: 'claimNickname', nickname });
}

describe.skipIf(!emulatorAvailable)('Firebase account backend', () => {
  let alice: TestIdentity;
  let bob: TestIdentity;
  let adminApp: ReturnType<typeof initializeAdminApp>;

  beforeAll(async () => {
    process.env.FIREBASE_PROJECT_ID = projectId;
    process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
    process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    alice = await createIdentity('alice');
    bob = await createIdentity('bob');
    adminApp = getApps()[0] ?? initializeAdminApp({ projectId });
  });

  afterAll(async () => {
    await Promise.all([deleteApp(alice.app), deleteApp(bob.app)]);
    if (adminApp) await deleteAdminApp(adminApp);
  });

  it('denies account actions and server identity before policy acceptance', async () => {
    const pending = await createIdentity('pending-consent');
    try {
      await call(pending, { action: 'initialize' });
      await expect(call(pending, { action: 'claimNickname', nickname: 'PendingPilot' }))
        .rejects.toMatchObject({ code: 'functions/failed-precondition' });
      const profile = getFirestore(adminApp).collection('profiles').doc(pending.uid);
      await profile.update({ nickname: 'PendingPilot' });
      const idToken = await pending.auth.currentUser!.getIdToken();
      await expect(verifyOnlineIdentity(idToken)).resolves.toBeUndefined();
      await call(pending, { action: 'acceptPolicies', policyVersion: '1', ageConfirmed: true });
      await expect(verifyOnlineIdentity(idToken)).resolves.toMatchObject({
        uid: pending.uid,
        nickname: 'PendingPilot',
      });
    } finally {
      await call(pending, { action: 'deleteAccount', confirmation: 'DELETE' });
      await deleteApp(pending.app);
    }
  }, 30_000);

  it('atomically claims nicknames and authorizes friend, party, report, and deletion operations', async () => {
    const aliceProfile = await call<{ friendCode: string }>(alice, { action: 'initialize' });
    const bobProfile = await call<{ friendCode: string }>(bob, { action: 'initialize' });
    await call(alice, { action: 'acceptPolicies', policyVersion: '1', ageConfirmed: true });
    await call(bob, { action: 'acceptPolicies', policyVersion: '1', ageConfirmed: true });
    await call(alice, { action: 'claimNickname', nickname: 'AlicePilot' });
    await expect(call(bob, { action: 'claimNickname', nickname: 'alicepilot' }))
      .rejects.toMatchObject({ code: 'functions/already-exists' });
    await call(bob, { action: 'claimNickname', nickname: 'BobPilot' });

    const found = await call<{ uid: string; nickname: string; friendCode: string } | null>(alice, {
      action: 'searchPlayer', query: bobProfile.friendCode,
    });
    expect(found).toMatchObject({ uid: bob.uid, nickname: 'BobPilot' });
    await call(alice, { action: 'sendFriendRequest', friendCode: bobProfile.friendCode });
    const bobSummary = await call<{ incomingRequests: Array<{ id: string }> }>(bob, { action: 'summary' });
    expect(bobSummary.incomingRequests).toHaveLength(1);
    await call(bob, { action: 'respondFriendRequest', requestId: bobSummary.incomingRequests[0]!.id, accept: true });
    const aliceSummary = await call<{ friends: Array<{ uid: string }>; profile: { friendCode: string } }>(alice, { action: 'summary' });
    expect(aliceSummary.friends.map(friend => friend.uid)).toContain(bob.uid);
    expect(aliceSummary.profile.friendCode).toBe(aliceProfile.friendCode);

    const party = await call<{ partyId: string }>(alice, { action: 'createParty' });
    const invite = await call<{ token: string; expiresAt: string }>(alice, { action: 'createPartyInvite' });
    expect(new Date(invite.expiresAt).getTime()).toBeGreaterThan(Date.now());
    await call(bob, { action: 'acceptPartyInvite', token: invite.token });
    const partySummary = await call<{ party: { memberUids: string[] } }>(bob, { action: 'summary' });
    expect(partySummary.party.memberUids).toEqual([alice.uid, bob.uid]);
    expect(party.partyId).toBeTruthy();
    await expect(call(bob, { action: 'acceptPartyInvite', token: invite.token }))
      .rejects.toMatchObject({ code: 'functions/deadline-exceeded' });
    const mutedInvite = await call<{ token: string }>(alice, { action: 'createPartyInvite' });
    await call(bob, { action: 'setControl', targetUid: alice.uid, control: 'mute', enabled: true });
    await expect(call(bob, { action: 'acceptPartyInvite', token: mutedInvite.token }))
      .rejects.toMatchObject({ code: 'functions/permission-denied' });

    const matchId = '0123456789abcdef01234567';
    await persistMatchHistory(matchId, { sun: 5, moon: 2 }, [
      { uid: alice.uid, team: 'sun' }, { uid: bob.uid, team: 'moon' },
    ]);
    const server = createGameServer({ host: '127.0.0.1', port: 0, autoTick: false });
    const address = await server.listen();
    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws`);
    const messages: ServerMessage[] = [];
    socket.on('message', data => messages.push(JSON.parse(data.toString()) as ServerMessage));
    async function waitFor(type: ServerMessage['type']): Promise<ServerMessage> {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const index = messages.findIndex(message => message.type === type);
        if (index >= 0) return messages.splice(index, 1)[0]!;
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      throw new Error(`Timed out waiting for ${type}.`);
    }
    try {
      await new Promise<void>((resolve, reject) => {
        socket.once('open', resolve);
        socket.once('error', reject);
      });
      await waitFor('hello');
      socket.send(JSON.stringify({
        version: 1,
        type: 'identity.connect',
        idToken: await alice.auth.currentUser!.getIdToken(),
        hero: 'KOR',
      }));
      await waitFor('identity.ready');
      socket.send(JSON.stringify({ version: 1, type: 'room.create', hero: 'KOR' }));
      await waitFor('room.joined');
      const lobby = await waitFor('lobby.update') as Extract<ServerMessage, { type: 'lobby.update' }>;
      expect(lobby.roster[0]?.name).toBe('AlicePilot');
    } finally {
      socket.close();
      await server.close();
    }
    const history = await call<{ history: Array<{ matchId: string; result: string }> }>(alice, { action: 'summary' });
    expect(history.history[0]).toMatchObject({ matchId, result: 'win' });
    await call(alice, { action: 'reportPlayer', targetUid: bob.uid, reason: 'cheating', matchId });
    await call(alice, { action: 'setControl', targetUid: bob.uid, control: 'block', enabled: true });
    const safety = await call<{ blockedUids: string[]; friends: Array<{ uid: string }> }>(alice, { action: 'summary' });
    expect(safety.blockedUids).toContain(bob.uid);
    expect(safety.friends).toHaveLength(0);

    expect(await call<{ deleted: boolean }>(bob, { action: 'deleteAccount', confirmation: 'DELETE' }))
      .toEqual({ deleted: true });
    await expect(getAuth(adminApp).getUser(bob.uid)).rejects.toMatchObject({ code: 'auth/user-not-found' });
    expect((await getFirestore(adminApp).collection('profiles').doc(bob.uid).get()).exists).toBe(false);
    const aliceAfterDeletion = await call<{ friends: Array<{ uid: string }>; party: { memberUids: string[] } | null }>(alice, { action: 'summary' });
    expect(aliceAfterDeletion.friends).toHaveLength(0);
    expect(aliceAfterDeletion.party?.memberUids).toEqual([alice.uid]);
  }, 30_000);

  it('awards match Coins and daily quests once, then atomically purchases cosmetics', async () => {
    const aliceProgress = await createIdentity('stage5-alice');
    const bobProgress = await createIdentity('stage5-bob');
    try {
      await prepareAccount(aliceProgress, 'StageFiveAlice');
      await prepareAccount(bobProgress, 'StageFiveBob');
      const participants = [
        {
          uid: aliceProgress.uid,
          team: 'sun' as const,
          hero: 'KOR',
          stats: { kills: 5, objectives: 2, echoReveals: 3, damage: 500, healing: 300 },
        },
        { uid: bobProgress.uid, team: 'moon' as const, hero: 'SIS' },
      ];
      await Promise.all([
        persistMatchHistory('stage5-match-one', { sun: 5, moon: 2 }, participants, 'casual'),
        persistMatchHistory('stage5-match-one', { sun: 5, moon: 2 }, participants, 'casual'),
      ]);
      await persistMatchHistory('stage5-match-two', { sun: 5, moon: 2 }, participants, 'custom');
      await persistMatchHistory('stage5-match-three', { sun: 1, moon: 5 }, participants, 'casual');
      await persistMatchHistory('stage5-one-human', { sun: 5, moon: 0 }, [
        {
          uid: aliceProgress.uid,
          team: 'sun',
          hero: 'KOR',
          stats: { kills: 50, objectives: 20, echoReveals: 30, damage: 5000, healing: 3000 },
        },
      ], 'custom');

      const summary = await callProgression<{
        coins: number;
        accountLevel: number;
        rerollUsed: boolean;
        quests: Array<{ id: string; target: number; progress: number; claimed: boolean }>;
        mastery: Array<{ hero: string; points: number; badge: string }>;
      }>(aliceProgress, { action: 'summary' });
      expect(summary.coins).toBe(130);
      expect(summary.accountLevel).toBe(1);
      expect(summary.quests).toHaveLength(3);
      expect(summary.quests.every(quest => quest.progress === quest.target)).toBe(true);
      expect(summary.rerollUsed).toBe(false);
      expect(summary.mastery).toContainEqual({ hero: 'KOR', points: 40, badge: 'none' });
      const profile = await getFirestore(adminApp).collection('profiles').doc(aliceProgress.uid).get();
      expect(profile.get('experience')).toBe(260);

      const day = dailyQuestDay();
      const questClaims = await Promise.all(summary.quests.map(quest =>
        callProgression(aliceProgress, {
          action: 'claimQuest',
          questId: quest.id,
          idempotencyKey: `quest:${day}:${quest.id}`,
        })));
      expect(questClaims).toHaveLength(3);
      const firstQuestId = summary.quests[0]!.id;
      await expect(callProgression(aliceProgress, {
        action: 'claimQuest',
        questId: firstQuestId,
        idempotencyKey: `quest:${day}:${firstQuestId}`,
      })).resolves.toMatchObject({ alreadyClaimed: true, coins: 430 });

      const bobQuests = await callProgression<{
        rerollUsed: boolean;
        quests: Array<{ id: string; claimed: boolean }>;
      }>(bobProgress, { action: 'summary' });
      const rerolled = await callProgression<{ questId: string; replacementId: string }>(bobProgress, {
        action: 'rerollQuest',
        questId: bobQuests.quests[0]!.id,
      });
      expect(rerolled.questId).not.toBe(rerolled.replacementId);
      const bobAfterReroll = await callProgression<{ rerollUsed: boolean; quests: Array<{ id: string }> }>(
        bobProgress,
        { action: 'summary' },
      );
      expect(bobAfterReroll.rerollUsed).toBe(true);
      expect(bobAfterReroll.quests.map(quest => quest.id)).toContain(rerolled.replacementId);
      await expect(callProgression(bobProgress, {
        action: 'rerollQuest',
        questId: bobAfterReroll.quests[0]!.id,
      })).rejects.toMatchObject({ code: 'functions/failed-precondition' });

      const wallet = getFirestore(adminApp).collection('wallets').doc(aliceProgress.uid);
      await wallet.set({ coins: 1500 });
      const purchases = await Promise.all([
        callProgression(aliceProgress, {
          action: 'purchase', itemId: 'skin-kor-color-one', idempotencyKey: 'purchase:skin-kor-color-one',
        }),
        callProgression(aliceProgress, {
          action: 'purchase', itemId: 'skin-kor-color-one', idempotencyKey: 'purchase:skin-kor-color-one',
        }),
      ]);
      expect(purchases).toContainEqual(expect.objectContaining({ coins: 700, itemId: 'skin-kor-color-one' }));
      const afterPurchase = await callProgression<{
        coins: number;
        inventory: string[];
        cosmetics: Array<{ price: number }>;
      }>(aliceProgress, { action: 'summary' });
      expect(afterPurchase.coins).toBe(700);
      expect(afterPurchase.inventory).toEqual(['skin-kor-color-one']);
      expect(afterPurchase.cosmetics).toHaveLength(30);
      expect(Math.min(...afterPurchase.cosmetics.map(item => item.price))).toBe(500);
      expect(Math.max(...afterPurchase.cosmetics.map(item => item.price))).toBe(1500);
    } finally {
      await Promise.all([
        call(aliceProgress, { action: 'deleteAccount', confirmation: 'DELETE' }),
        call(bobProgress, { action: 'deleteAccount', confirmation: 'DELETE' }),
      ]);
      await Promise.all([deleteApp(aliceProgress.app), deleteApp(bobProgress.app)]);
    }
  }, 30_000);

  it('stores ranked RP, hidden Elo MMR, season leaderboard and MVP bonus idempotently', async () => {
    const players = await Promise.all(Array.from({ length: 6 }, (_, index) =>
      createIdentity(`stage5-ranked-${index}`)));
    try {
      await Promise.all(players.map((player, index) => prepareAccount(player, `RankedPilot${index}`)));
      const seasonId = currentSeason();
      const rankCollection = getFirestore(adminApp).collection('rankedProfiles');
      await Promise.all(players.map(player => rankCollection.doc(player.uid).set({
        totalRp: player.uid === players[3]!.uid ? 100 : 0,
        mmr: 1000,
        seasonId,
      })));
      const participants = players.map((player, index) => ({
        uid: player.uid,
        team: index < 3 ? 'sun' as const : 'moon' as const,
        hero: ['KOR', 'SIS', 'UMAY', 'ATMACA', 'VEGA', 'BORA'][index],
        abandoned: index === 5,
      }));
      await Promise.all([
        persistMatchHistory('stage5-ranked-match', { sun: 5, moon: 2 }, participants, 'ranked', players[3]!.uid),
        persistMatchHistory('stage5-ranked-match', { sun: 5, moon: 2 }, participants, 'ranked', players[3]!.uid),
      ]);
      const winnerRank = await rankCollection.doc(players[0]!.uid).get();
      const mvpLossRank = await rankCollection.doc(players[3]!.uid).get();
      const abandonedRank = await rankCollection.doc(players[5]!.uid).get();
      expect(winnerRank.data()).toMatchObject({ totalRp: 25, mmr: 1016, seasonId });
      expect(mvpLossRank.data()).toMatchObject({ totalRp: 75, mmr: 984, seasonId });
      expect(abandonedRank.get('abandonCount')).toBe(1);
      expect(Number(abandonedRank.get('cooldownUntil')?.toMillis())).toBeGreaterThan(Date.now());
      const verifiedAbandoner = await verifyOnlineIdentity(await players[5]!.auth.currentUser!.getIdToken());
      expect(verifiedAbandoner?.rankedCooldownUntil).toBeGreaterThan(Date.now());

      const summary = await callProgression<Record<string, unknown>>(players[3]!, { action: 'summary' });
      expect(summary).not.toHaveProperty('mmr');
      expect(summary).toMatchObject({ totalRp: 75, coins: 30 });
      const leaderboard = await callProgression<{
        seasonId: string;
        entries: Array<{ nickname: string; totalRp: number }>;
      }>(players[0]!, { action: 'leaderboard' });
      expect(leaderboard.seasonId).toBe(seasonId);
      expect(leaderboard.entries).toContainEqual(expect.objectContaining({ nickname: 'RankedPilot3', totalRp: 75 }));

      const priorSeason = '2026-12';
      const previousEntries = getFirestore(adminApp).collection('leaderboards').doc(priorSeason).collection('entries');
      await Promise.all(players.map((player, index) =>
        previousEntries.doc(player.uid).set({
          uid: player.uid,
          nickname: `RankedPilot${index}`,
          totalRp: index * 100,
          rank: 'Çaylak',
          seasonId: priorSeason,
        })));
      expect(await awardSeasonRewards(getFirestore(adminApp), priorSeason)).toBe(6);
      expect(await awardSeasonRewards(getFirestore(adminApp), priorSeason)).toBe(0);
      const seasonReward = await getFirestore(adminApp).collection('users').doc(players[0]!.uid)
        .collection('seasonRewards').doc(priorSeason).get();
      expect(seasonReward.data()).toMatchObject({
        seasonId: priorSeason,
        cosmeticId: 'season-frame-2026-12-tier-0',
      });
    } finally {
      await Promise.all(players.map(async player => {
        await call(player, { action: 'deleteAccount', confirmation: 'DELETE' });
        await deleteApp(player.app);
      }));
    }
  }, 30_000);
});
