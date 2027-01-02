import { randomBytes, createHash } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import {
  FieldValue,
  Timestamp,
  getFirestore,
  type DocumentData,
  type Query,
} from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  awardSeasonRewards,
  claimDailyQuest,
  progressionSummary,
  purchaseCosmetic,
  rerollDailyQuest,
  seasonLeaderboard,
} from '../../src/shared/progression-store';
import { DAILY_QUESTS, previousSeason, validIdempotencyKey } from '../../src/shared/progression';

initializeApp();
const db = getFirestore();
const auth = getAuth();
const friendAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const reservedNicknames = new Set(['admin', 'administrator', 'bot', 'moderator', 'support', 'system', 'volta']);
const reportReasons = new Set(['cheating', 'harassment', 'griefing', 'other']);
const rateLimits: Record<string, number> = {
  searchPlayer: 20,
  sendFriendRequest: 10,
  createPartyInvite: 5,
  reportPlayer: 5,
};

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpsError('invalid-argument', 'Invalid request.');
  }
  return value as Record<string, unknown>;
}

function stringField(data: Record<string, unknown>, field: string, maxLength: number): string {
  const value = data[field];
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
    throw new HttpsError('invalid-argument', `Invalid ${field}.`);
  }
  return value.trim();
}

function callerUid(request: CallableRequest<unknown>): string {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in is required.');
  return request.auth.uid;
}

async function requirePolicyAcceptance(uid: string): Promise<void> {
  const profile = await db.collection('profiles').doc(uid).get();
  if (!profile.exists || profile.get('acceptedPolicyVersion') !== '1') {
    throw new HttpsError('failed-precondition', 'Accept the current policies first.');
  }
}

function normalizeNickname(value: unknown): { nickname: string; key: string } {
  if (typeof value !== 'string') throw new HttpsError('invalid-argument', 'Invalid nickname.');
  const nickname = value.normalize('NFKC').trim();
  const key = nickname.toLowerCase();
  if (!/^[a-zA-Z0-9_]{3,16}$/.test(nickname) || reservedNicknames.has(key)) {
    throw new HttpsError('invalid-argument', 'Nickname must be 3–16 letters, numbers, or underscores.');
  }
  return { nickname, key };
}

function makeFriendCode(): string {
  let code = '';
  for (let index = 0; index < 8; index++) {
    code += friendAlphabet[randomBytes(1)[0]! % friendAlphabet.length];
  }
  return code;
}

function profileResult(uid: string, data: DocumentData) {
  const createdAt = data.createdAt instanceof Timestamp ? data.createdAt.toDate().toISOString() : '';
  return {
    uid,
    friendCode: String(data.friendCode ?? ''),
    nickname: typeof data.nickname === 'string' ? data.nickname : null,
    createdAt,
    acceptedPolicyVersion: typeof data.acceptedPolicyVersion === 'string' ? data.acceptedPolicyVersion : undefined,
  };
}

async function ensureProfile(uid: string) {
  const profileRef = db.collection('profiles').doc(uid);
  const existing = await profileRef.get();
  if (existing.exists) return profileResult(uid, existing.data()!);
  for (let attempt = 0; attempt < 8; attempt++) {
    const friendCode = makeFriendCode();
    const codeRef = db.collection('friendCodes').doc(friendCode);
    const created = await db.runTransaction(async transaction => {
      const [profile, code] = await Promise.all([transaction.get(profileRef), transaction.get(codeRef)]);
      if (profile.exists) return profileResult(uid, profile.data()!);
      if (code.exists) return undefined;
      transaction.create(profileRef, {
        friendCode,
        nickname: null,
        nicknameKey: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.create(codeRef, { uid, createdAt: FieldValue.serverTimestamp() });
      return { uid, friendCode, nickname: null, createdAt: '' };
    });
    if (created) return created;
  }
  throw new HttpsError('resource-exhausted', 'Could not allocate a friend code.');
}

function timestampString(value: unknown): string {
  return value instanceof Timestamp ? value.toDate().toISOString() : '';
}

async function limited(uid: string, action: string): Promise<void> {
  const maximum = rateLimits[action];
  if (!maximum) return;
  const reference = db.collection('rateLimits').doc(`${uid}_${action}`);
  const now = Date.now();
  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(reference);
    const windowStart = snapshot.get('windowStart') instanceof Timestamp
      ? (snapshot.get('windowStart') as Timestamp).toMillis() : 0;
    const count = Number(snapshot.get('count') ?? 0);
    if (now - windowStart >= 60_000) {
      transaction.set(reference, { uid, windowStart: Timestamp.fromMillis(now), count: 1 });
    } else {
      if (count >= maximum) throw new HttpsError('resource-exhausted', 'Try again later.');
      transaction.update(reference, { count: FieldValue.increment(1) });
    }
  });
}

async function getSummary(uid: string) {
  const profileSnapshot = await db.collection('profiles').doc(uid).get();
  if (!profileSnapshot.exists) throw new HttpsError('failed-precondition', 'Account profile is not initialized.');
  const profile = profileSnapshot.data()!;
  const friendsSnapshot = await db.collection('friendships').doc(uid).collection('members').get();
  const friends = (await Promise.all(friendsSnapshot.docs.map(async friend => {
    const other = await db.collection('profiles').doc(String(friend.get('friendUid'))).get();
    if (!other.exists || typeof other.get('nickname') !== 'string') return undefined;
    return {
      uid: other.id,
      nickname: other.get('nickname') as string,
      friendCode: String(other.get('friendCode') ?? ''),
    };
  }))).filter((friend): friend is NonNullable<typeof friend> => friend !== undefined);

  const requestsSnapshot = await db.collection('friendRequests')
    .where('toUid', '==', uid).where('status', '==', 'pending').limit(50).get();
  const incomingRequests = (await Promise.all(requestsSnapshot.docs.map(async request => {
    const sender = await db.collection('profiles').doc(String(request.get('fromUid'))).get();
    if (!sender.exists || typeof sender.get('nickname') !== 'string') return undefined;
    return {
      id: request.id,
      uid: sender.id,
      nickname: sender.get('nickname') as string,
      friendCode: String(sender.get('friendCode') ?? ''),
    };
  }))).filter((request): request is NonNullable<typeof request> => request !== undefined);

  const membership = await db.collection('partyMemberships').doc(uid).get();
  let party = null;
  if (membership.exists) {
    const partySnapshot = await db.collection('parties').doc(String(membership.get('partyId'))).get();
    if (partySnapshot.exists) {
      const partyData = partySnapshot.data()!;
      const memberUids = Array.isArray(partyData.memberUids) ? partyData.memberUids.filter(
        (memberUid): memberUid is string => typeof memberUid === 'string') : [];
      const members = (await Promise.all(memberUids.map(async memberUid => {
        const memberProfile = await db.collection('profiles').doc(memberUid).get();
        if (!memberProfile.exists || typeof memberProfile.get('nickname') !== 'string') return undefined;
        return {
          uid: memberUid,
          nickname: memberProfile.get('nickname') as string,
          friendCode: String(memberProfile.get('friendCode') ?? ''),
        };
      }))).filter((member): member is NonNullable<typeof member> => member !== undefined);
      party = { id: partySnapshot.id, leaderUid: String(partyData.leaderUid), memberUids, members };
    }
  }

  const historySnapshot = await db.collection('users').doc(uid).collection('matchHistory')
    .orderBy('completedAt', 'desc').limit(20).get();
  const history = historySnapshot.docs.map(match => ({
    matchId: match.id,
    result: match.get('result') === 'win' ? 'win' as const : 'loss' as const,
    score: {
      sun: Number(match.get('score.sun') ?? 0),
      moon: Number(match.get('score.moon') ?? 0),
    },
    completedAt: timestampString(match.get('completedAt')),
  }));
  const [blocked, muted] = await Promise.all([
    db.collection('userControls').doc(uid).collection('blocked').get(),
    db.collection('userControls').doc(uid).collection('muted').get(),
  ]);
  return {
    profile: profileResult(uid, profile),
    friends,
    incomingRequests,
    party,
    history,
    blockedUids: blocked.docs.map(item => item.id),
    mutedUids: muted.docs.map(item => item.id),
  };
}

async function lookupPlayer(query: string) {
  if (/^[23456789A-HJ-NP-Z]{8}$/.test(query.toUpperCase())) {
    const code = await db.collection('friendCodes').doc(query.toUpperCase()).get();
    if (!code.exists) return undefined;
    const profile = await db.collection('profiles').doc(String(code.get('uid'))).get();
    if (!profile.exists || typeof profile.get('nickname') !== 'string') return undefined;
    return { uid: profile.id, nickname: profile.get('nickname') as string, friendCode: query.toUpperCase() };
  }
  const normalized = normalizeNickname(query);
  const claim = await db.collection('nicknameClaims').doc(normalized.key).get();
  if (!claim.exists) return undefined;
  const profile = await db.collection('profiles').doc(String(claim.get('uid'))).get();
  if (!profile.exists || typeof profile.get('nickname') !== 'string') return undefined;
  return {
    uid: profile.id,
    nickname: profile.get('nickname') as string,
    friendCode: String(profile.get('friendCode') ?? ''),
  };
}

async function sendFriendRequest(uid: string, friendCode: string): Promise<void> {
  const targetCode = friendCode.toUpperCase();
  if (!/^[23456789A-HJ-NP-Z]{8}$/.test(targetCode)) {
    throw new HttpsError('invalid-argument', 'Invalid friend code.');
  }
  const codeSnapshot = await db.collection('friendCodes').doc(targetCode).get();
  if (!codeSnapshot.exists) throw new HttpsError('not-found', 'Player was not found.');
  const targetUid = String(codeSnapshot.get('uid'));
  if (targetUid === uid) throw new HttpsError('failed-precondition', 'You cannot add yourself.');
  const requestRef = db.collection('friendRequests').doc(`${uid}_${targetUid}`);
  const reverseRequestRef = db.collection('friendRequests').doc(`${targetUid}_${uid}`);
  const ownFriendRef = db.collection('friendships').doc(uid).collection('members').doc(targetUid);
  const otherFriendRef = db.collection('friendships').doc(targetUid).collection('members').doc(uid);
  const ownBlockRef = db.collection('userControls').doc(uid).collection('blocked').doc(targetUid);
  const reverseBlockRef = db.collection('userControls').doc(targetUid).collection('blocked').doc(uid);
  await db.runTransaction(async transaction => {
    const [target, request, reverse, ownFriend, otherFriend, ownBlock, reverseBlock] = await Promise.all([
      transaction.get(db.collection('profiles').doc(targetUid)),
      transaction.get(requestRef),
      transaction.get(reverseRequestRef),
      transaction.get(ownFriendRef),
      transaction.get(otherFriendRef),
      transaction.get(ownBlockRef),
      transaction.get(reverseBlockRef),
    ]);
    if (!target.exists || !target.get('nickname')) throw new HttpsError('not-found', 'Player was not found.');
    if (ownBlock.exists || reverseBlock.exists) throw new HttpsError('permission-denied', 'Friend request is unavailable.');
    if (ownFriend.exists || otherFriend.exists) throw new HttpsError('already-exists', 'You are already friends.');
    if (request.exists && request.get('status') === 'pending') throw new HttpsError('already-exists', 'Request is already pending.');
    if (reverse.exists && reverse.get('status') === 'pending') throw new HttpsError('failed-precondition', 'This player has already requested you.');
    transaction.set(requestRef, {
      fromUid: uid,
      toUid: targetUid,
      status: 'pending',
      createdAt: FieldValue.serverTimestamp(),
    });
  });
}

async function respondFriendRequest(uid: string, requestId: string, accept: boolean): Promise<void> {
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(requestId)) throw new HttpsError('invalid-argument', 'Invalid request.');
  const reference = db.collection('friendRequests').doc(requestId);
  await db.runTransaction(async transaction => {
    const request = await transaction.get(reference);
    if (!request.exists || request.get('toUid') !== uid || request.get('status') !== 'pending') {
      throw new HttpsError('not-found', 'Friend request is no longer available.');
    }
    const fromUid = String(request.get('fromUid'));
    const [ownBlock, otherBlock] = await Promise.all([
      transaction.get(db.collection('userControls').doc(uid).collection('blocked').doc(fromUid)),
      transaction.get(db.collection('userControls').doc(fromUid).collection('blocked').doc(uid)),
    ]);
    transaction.update(reference, { status: accept && !ownBlock.exists && !otherBlock.exists ? 'accepted' : 'declined' });
    if (accept && !ownBlock.exists && !otherBlock.exists) {
      transaction.set(db.collection('friendships').doc(uid).collection('members').doc(fromUid), {
        friendUid: fromUid,
        createdAt: FieldValue.serverTimestamp(),
      });
      transaction.set(db.collection('friendships').doc(fromUid).collection('members').doc(uid), {
        friendUid: uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
  });
}

async function removeFriend(uid: string, targetUid: string): Promise<void> {
  const ownRef = db.collection('friendships').doc(uid).collection('members').doc(targetUid);
  const otherRef = db.collection('friendships').doc(targetUid).collection('members').doc(uid);
  const requestRefs = [
    db.collection('friendRequests').doc(`${uid}_${targetUid}`),
    db.collection('friendRequests').doc(`${targetUid}_${uid}`),
  ];
  await db.runTransaction(async transaction => {
    const [own, other, forwardRequest, reverseRequest] = await Promise.all([
      transaction.get(ownRef), transaction.get(otherRef),
      transaction.get(requestRefs[0]!), transaction.get(requestRefs[1]!),
    ]);
    if (!own.exists && !other.exists) throw new HttpsError('not-found', 'Friend was not found.');
    if (own.exists) transaction.delete(ownRef);
    if (other.exists) transaction.delete(otherRef);
    if (forwardRequest.exists) transaction.delete(requestRefs[0]!);
    if (reverseRequest.exists) transaction.delete(requestRefs[1]!);
  });
}

async function setControl(uid: string, targetUid: string, control: 'block' | 'mute', enabled: boolean): Promise<void> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetUid) || uid === targetUid) {
    throw new HttpsError('invalid-argument', 'Invalid player.');
  }
  const target = db.collection('profiles').doc(targetUid);
  const controlName = control === 'block' ? 'blocked' : 'muted';
  const reference = db.collection('userControls').doc(uid).collection(controlName).doc(targetUid);
  const ownFriend = db.collection('friendships').doc(uid).collection('members').doc(targetUid);
  const otherFriend = db.collection('friendships').doc(targetUid).collection('members').doc(uid);
  const requestRefs = [
    db.collection('friendRequests').doc(`${uid}_${targetUid}`),
    db.collection('friendRequests').doc(`${targetUid}_${uid}`),
  ];
  await db.runTransaction(async transaction => {
    const [targetSnapshot, own, other, forward, reverse] = await Promise.all([
      transaction.get(target), transaction.get(ownFriend), transaction.get(otherFriend),
      transaction.get(requestRefs[0]!), transaction.get(requestRefs[1]!),
    ]);
    if (!targetSnapshot.exists) throw new HttpsError('not-found', 'Player was not found.');
    if (enabled) transaction.set(reference, { createdAt: FieldValue.serverTimestamp() });
    else transaction.delete(reference);
    if (control === 'block' && enabled) {
      if (own.exists) transaction.delete(ownFriend);
      if (other.exists) transaction.delete(otherFriend);
      if (forward.exists) transaction.delete(requestRefs[0]!);
      if (reverse.exists) transaction.delete(requestRefs[1]!);
    }
  });
}

async function createParty(uid: string): Promise<string> {
  const membershipRef = db.collection('partyMemberships').doc(uid);
  const partyRef = db.collection('parties').doc();
  await db.runTransaction(async transaction => {
    const membership = await transaction.get(membershipRef);
    if (membership.exists) {
      const current = await transaction.get(db.collection('parties').doc(String(membership.get('partyId'))));
      if (current.exists) throw new HttpsError('already-exists', 'You are already in a party.');
      transaction.delete(membershipRef);
    }
    transaction.create(partyRef, {
      leaderUid: uid,
      memberUids: [uid],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    transaction.set(membershipRef, { partyId: partyRef.id, joinedAt: FieldValue.serverTimestamp() });
  });
  return partyRef.id;
}

async function createPartyInvite(uid: string): Promise<{ token: string; expiresAt: string }> {
  await limited(uid, 'createPartyInvite');
  const membership = await db.collection('partyMemberships').doc(uid).get();
  if (!membership.exists) throw new HttpsError('failed-precondition', 'Create or join a party first.');
  const partyRef = db.collection('parties').doc(String(membership.get('partyId')));
  const token = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(token).digest('hex');
  const expiresAt = Timestamp.fromMillis(Date.now() + 20 * 60_000);
  await db.runTransaction(async transaction => {
    const party = await transaction.get(partyRef);
    if (!party.exists || party.get('leaderUid') !== uid) {
      throw new HttpsError('permission-denied', 'Only the party leader can invite players.');
    }
    if (!Array.isArray(party.get('memberUids')) || party.get('memberUids').length >= 3) {
      throw new HttpsError('failed-precondition', 'The party is full.');
    }
    transaction.create(db.collection('partyInvites').doc(hash), {
      partyId: partyRef.id,
      createdBy: uid,
      expiresAt,
      used: false,
    });
  });
  return { token, expiresAt: expiresAt.toDate().toISOString() };
}

async function acceptPartyInvite(uid: string, token: string): Promise<string> {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) throw new HttpsError('invalid-argument', 'Invalid invitation.');
  const hash = createHash('sha256').update(token).digest('hex');
  const inviteRef = db.collection('partyInvites').doc(hash);
  const membershipRef = db.collection('partyMemberships').doc(uid);
  return db.runTransaction(async transaction => {
    const invite = await transaction.get(inviteRef);
    if (!invite.exists || invite.get('used') || !(invite.get('expiresAt') instanceof Timestamp) ||
      (invite.get('expiresAt') as Timestamp).toMillis() <= Date.now()) {
      throw new HttpsError('deadline-exceeded', 'Invitation expired or already used.');
    }
    const partyRef = db.collection('parties').doc(String(invite.get('partyId')));
    const inviterUid = String(invite.get('createdBy'));
    const [party, membership, blocked, muted] = await Promise.all([
      transaction.get(partyRef),
      transaction.get(membershipRef),
      transaction.get(db.collection('userControls').doc(uid).collection('blocked').doc(inviterUid)),
      transaction.get(db.collection('userControls').doc(uid).collection('muted').doc(inviterUid)),
    ]);
    if (blocked.exists || muted.exists) throw new HttpsError('permission-denied', 'Invitation is unavailable.');
    if (membership.exists) throw new HttpsError('already-exists', 'Leave your current party first.');
    const memberUids = party.get('memberUids');
    if (!party.exists || !Array.isArray(memberUids) || memberUids.length >= 3) {
      throw new HttpsError('failed-precondition', 'Party is full or unavailable.');
    }
    if (memberUids.includes(uid)) throw new HttpsError('already-exists', 'You are already in this party.');
    transaction.update(partyRef, { memberUids: [...memberUids, uid], updatedAt: FieldValue.serverTimestamp() });
    transaction.create(membershipRef, { partyId: partyRef.id, joinedAt: FieldValue.serverTimestamp() });
    transaction.update(inviteRef, { used: true, usedBy: uid, usedAt: FieldValue.serverTimestamp() });
    return partyRef.id;
  });
}

async function leaveParty(uid: string): Promise<void> {
  const membershipRef = db.collection('partyMemberships').doc(uid);
  await db.runTransaction(async transaction => {
    const membership = await transaction.get(membershipRef);
    if (!membership.exists) throw new HttpsError('failed-precondition', 'You are not in a party.');
    const partyRef = db.collection('parties').doc(String(membership.get('partyId')));
    const party = await transaction.get(partyRef);
    if (party.exists) {
      const members = (party.get('memberUids') as unknown[]).filter(memberUid => memberUid !== uid);
      if (members.length === 0) transaction.delete(partyRef);
      else transaction.update(partyRef, {
        memberUids: members,
        leaderUid: party.get('leaderUid') === uid ? members[0] : party.get('leaderUid'),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    transaction.delete(membershipRef);
  });
}

async function reportPlayer(uid: string, data: Record<string, unknown>): Promise<void> {
  await limited(uid, 'reportPlayer');
  const targetUid = stringField(data, 'targetUid', 128);
  const reason = stringField(data, 'reason', 32);
  const matchId = data.matchId;
  if (uid === targetUid || !reportReasons.has(reason)) {
    throw new HttpsError('invalid-argument', 'Invalid report.');
  }
  if (matchId !== undefined && (typeof matchId !== 'string' || !/^[a-f0-9]{24}$/.test(matchId))) {
    throw new HttpsError('invalid-argument', 'Invalid match reference.');
  }
  const target = await db.collection('profiles').doc(targetUid).get();
  if (!target.exists) throw new HttpsError('not-found', 'Player was not found.');
  if (matchId) {
    const [ownMatch, targetMatch] = await Promise.all([
      db.collection('users').doc(uid).collection('matchHistory').doc(matchId).get(),
      db.collection('users').doc(targetUid).collection('matchHistory').doc(matchId).get(),
    ]);
    const participants = ownMatch.get('participantUids');
    if (!ownMatch.exists || !targetMatch.exists || !Array.isArray(participants) || !participants.includes(targetUid)) {
      throw new HttpsError('permission-denied', 'Match could not be verified.');
    }
  }
  await db.collection('reports').add({
    reporterUid: uid,
    targetUid,
    reason,
    matchId: matchId ?? null,
    createdAt: FieldValue.serverTimestamp(),
  });
}

async function deleteQuery(query: Query): Promise<void> {
  while (true) {
    const page = await query.limit(400).get();
    if (page.empty) return;
    const batch = db.batch();
    page.docs.forEach(document => batch.delete(document.ref));
    await batch.commit();
  }
}

async function deleteAccount(uid: string): Promise<void> {
  const profileRef = db.collection('profiles').doc(uid);
  const profile = await profileRef.get();
  const nickname = profile.get('nicknameKey');
  const friendCode = profile.get('friendCode');
  const ownFriendships = db.collection('friendships').doc(uid).collection('members');
  const ownFriends = await ownFriendships.get();
  await Promise.all(ownFriends.docs.map(friend =>
    db.collection('friendships').doc(String(friend.get('friendUid'))).collection('members').doc(uid).delete()));
  await db.recursiveDelete(db.collection('friendships').doc(uid));
  await deleteQuery(db.collection('friendRequests').where('fromUid', '==', uid));
  await deleteQuery(db.collection('friendRequests').where('toUid', '==', uid));
  const membershipRef = db.collection('partyMemberships').doc(uid);
  const membership = await membershipRef.get();
  if (membership.exists) {
    const partyRef = db.collection('parties').doc(String(membership.get('partyId')));
    await db.runTransaction(async transaction => {
      const party = await transaction.get(partyRef);
      if (!party.exists) return;
      const members = (party.get('memberUids') as unknown[]).filter(memberUid => memberUid !== uid);
      if (!members.length) transaction.delete(partyRef);
      else transaction.update(partyRef, {
        memberUids: members,
        leaderUid: party.get('leaderUid') === uid ? members[0] : party.get('leaderUid'),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    await membershipRef.delete();
  }
  await deleteQuery(db.collection('partyInvites').where('createdBy', '==', uid));
  await db.recursiveDelete(db.collection('userControls').doc(uid));
  await db.recursiveDelete(db.collection('users').doc(uid));
  await db.recursiveDelete(db.collection('quests').doc(uid));
  await Promise.all([
    db.collection('wallets').doc(uid).delete(),
    db.collection('rankedProfiles').doc(uid).delete(),
    db.collection('inventory').doc(uid).delete(),
    deleteQuery(db.collectionGroup('entries').where('uid', '==', uid)),
    deleteQuery(db.collection('economyLedger').where('uid', '==', uid)),
  ]);
  await deleteQuery(db.collection('reports').where('reporterUid', '==', uid));
  await deleteQuery(db.collection('reports').where('targetUid', '==', uid));
  if (typeof nickname === 'string') {
    const claimRef = db.collection('nicknameClaims').doc(nickname);
    const claim = await claimRef.get();
    if (claim.get('uid') === uid) await claimRef.delete();
  }
  if (typeof friendCode === 'string') await db.collection('friendCodes').doc(friendCode).delete();
  await profileRef.delete();
  await membershipRef.delete();
  const actions = Object.keys(rateLimits);
  await Promise.all(actions.map(action => db.collection('rateLimits').doc(`${uid}_${action}`).delete()));
  await auth.deleteUser(uid);
}

export const accountAction = onCall(async request => {
  const uid = callerUid(request);
  const data = record(request.data);
  const action = stringField(data, 'action', 32);
  if (!['initialize', 'acceptPolicies', 'summary', 'deleteAccount'].includes(action)) {
    await requirePolicyAcceptance(uid);
  }
  if (action === 'initialize') return await ensureProfile(uid);
  if (action === 'acceptPolicies') {
    if (data.policyVersion !== '1' || data.ageConfirmed !== true) {
      throw new HttpsError('failed-precondition', 'Age and policy confirmation are required.');
    }
    const profileRef = db.collection('profiles').doc(uid);
    const profile = await profileRef.get();
    if (!profile.exists) throw new HttpsError('failed-precondition', 'Account profile is not initialized.');
    await profileRef.update({
      acceptedPolicyVersion: '1',
      acceptedPolicyAt: FieldValue.serverTimestamp(),
      ageAttestedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { acceptedPolicyVersion: '1' };
  }
  if (action === 'claimNickname') {
    const { nickname, key } = normalizeNickname(data.nickname);
    const profileRef = db.collection('profiles').doc(uid);
    const claimRef = db.collection('nicknameClaims').doc(key);
    await db.runTransaction(async transaction => {
      const [profile, claim] = await Promise.all([transaction.get(profileRef), transaction.get(claimRef)]);
      if (!profile.exists) throw new HttpsError('failed-precondition', 'Account profile is not initialized.');
      if (claim.exists && claim.get('uid') !== uid) throw new HttpsError('already-exists', 'Nickname is already taken.');
      const previous = profile.get('nicknameKey');
      if (typeof previous === 'string' && previous !== key) transaction.delete(db.collection('nicknameClaims').doc(previous));
      transaction.set(claimRef, { uid, createdAt: FieldValue.serverTimestamp() });
      transaction.update(profileRef, { nickname, nicknameKey: key, updatedAt: FieldValue.serverTimestamp() });
    });
    return await getSummary(uid);
  }
  if (action === 'summary') return await getSummary(uid);
  if (action === 'searchPlayer') {
    await limited(uid, action);
    const query = stringField(data, 'query', 32);
    const player = await lookupPlayer(query);
    if (!player || player.uid === uid) return null;
    return player;
  }
  if (action === 'sendFriendRequest') {
    await limited(uid, action);
    await sendFriendRequest(uid, stringField(data, 'friendCode', 12));
    return { sent: true };
  }
  if (action === 'respondFriendRequest') {
    if (typeof data.accept !== 'boolean') throw new HttpsError('invalid-argument', 'Invalid response.');
    await respondFriendRequest(uid, stringField(data, 'requestId', 160), data.accept);
    return { updated: true };
  }
  if (action === 'removeFriend') {
    await removeFriend(uid, stringField(data, 'targetUid', 128));
    return { removed: true };
  }
  if (action === 'setControl') {
    if ((data.control !== 'block' && data.control !== 'mute') || typeof data.enabled !== 'boolean') {
      throw new HttpsError('invalid-argument', 'Invalid safety setting.');
    }
    await setControl(uid, stringField(data, 'targetUid', 128), data.control, data.enabled);
    return { updated: true };
  }
  if (action === 'createParty') return { partyId: await createParty(uid) };
  if (action === 'createPartyInvite') return await createPartyInvite(uid);
  if (action === 'acceptPartyInvite') {
    return { partyId: await acceptPartyInvite(uid, stringField(data, 'token', 64)) };
  }
  if (action === 'leaveParty') {
    await leaveParty(uid);
    return { left: true };
  }
  if (action === 'reportPlayer') {
    await reportPlayer(uid, data);
    return { submitted: true };
  }
  if (action === 'deleteAccount') {
    if (data.confirmation !== 'DELETE') throw new HttpsError('failed-precondition', 'Deletion confirmation is required.');
    await deleteAccount(uid);
    return { deleted: true };
  }
  throw new HttpsError('invalid-argument', 'Unknown account operation.');
});

export const progressionAction = onCall(async request => {
  const uid = callerUid(request);
  const data = record(request.data);
  const action = stringField(data, 'action', 32);
  await requirePolicyAcceptance(uid);
  if (action === 'summary') return await progressionSummary(db, uid);
  if (action === 'leaderboard') return await seasonLeaderboard(db);
  if (action === 'claimQuest') {
    const questId = data.questId;
    if (typeof questId !== 'string' || !DAILY_QUESTS.some(quest => quest.id === questId)) {
      throw new HttpsError('invalid-argument', 'Invalid daily quest.');
    }
    const idempotencyKey = data.idempotencyKey;
    if (!validIdempotencyKey(idempotencyKey)) throw new HttpsError('invalid-argument', 'Invalid idempotency key.');
    try {
      return await claimDailyQuest(db, uid, questId as typeof DAILY_QUESTS[number]['id'], idempotencyKey);
    } catch (error) {
      if (error instanceof Error && error.message === 'idempotency_key_conflict') {
        throw new HttpsError('already-exists', 'This idempotency key was used for another operation.');
      }
      if (error instanceof Error && error.message === 'quest_not_claimable') {
        throw new HttpsError('failed-precondition', 'This quest is not ready to claim.');
      }
      if (error instanceof Error && error.message === 'quest_not_active') {
        throw new HttpsError('invalid-argument', 'This quest is not active today.');
      }
      throw error;
    }
  }
  if (action === 'rerollQuest') {
    const questId = data.questId;
    if (typeof questId !== 'string' || !DAILY_QUESTS.some(quest => quest.id === questId)) {
      throw new HttpsError('invalid-argument', 'Invalid daily quest.');
    }
    try {
      return await rerollDailyQuest(db, uid, questId as typeof DAILY_QUESTS[number]['id']);
    } catch (error) {
      if (error instanceof Error && error.message === 'quest_reroll_used') {
        throw new HttpsError('failed-precondition', 'The daily quest reroll was already used.');
      }
      if (error instanceof Error && error.message === 'quest_already_claimed') {
        throw new HttpsError('failed-precondition', 'A claimed quest cannot be rerolled.');
      }
      if (error instanceof Error && error.message === 'quest_not_active') {
        throw new HttpsError('invalid-argument', 'This quest is not active today.');
      }
      throw error;
    }
  }
  if (action === 'purchase') {
    const itemId = stringField(data, 'itemId', 64);
    const idempotencyKey = data.idempotencyKey;
    if (!validIdempotencyKey(idempotencyKey)) throw new HttpsError('invalid-argument', 'Invalid idempotency key.');
    try {
      return await purchaseCosmetic(db, uid, itemId, idempotencyKey);
    } catch (error) {
      if (error instanceof Error && error.message === 'invalid_cosmetic') {
        throw new HttpsError('not-found', 'Cosmetic is not available.');
      }
      if (error instanceof Error && error.message === 'insufficient_coins') {
        throw new HttpsError('failed-precondition', 'Not enough Coins.');
      }
      if (error instanceof Error && error.message === 'cosmetic_already_owned') {
        throw new HttpsError('already-exists', 'Cosmetic is already owned.');
      }
      if (error instanceof Error && error.message === 'idempotency_key_conflict') {
        throw new HttpsError('already-exists', 'This idempotency key was used for another operation.');
      }
      throw error;
    }
  }
  throw new HttpsError('invalid-argument', 'Unknown progression operation.');
});

export const settleSeasonRewards = onSchedule(
  { schedule: '5 0 1 * *', timeZone: 'UTC' },
  async () => {
    const now = new Date();
    const seasonId = previousSeason(now);
    await awardSeasonRewards(db, seasonId);
  },
);
