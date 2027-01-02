import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import {
  getRankedProgress,
  recordOnlineMatch,
  type MatchMode,
  type MatchParticipant,
} from '../src/shared/progression-store';

export interface VerifiedOnlineIdentity {
  uid: string;
  nickname: string;
  accountLevel?: number;
  rankTierIndex?: number;
  rankedCooldownUntil?: number;
}

export interface PartyForQueue {
  id: string;
  leaderUid: string;
  memberUids: string[];
  progression?: Array<{
    uid: string;
    accountLevel: number;
    rankTierIndex: number;
    rankedCooldownUntil?: number;
  }>;
}

function configuredAdminApp() {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const emulator = Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST);
  const explicitCredentials = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);
  const cloudRuntime = Boolean(process.env.K_SERVICE);
  if (!projectId || (!emulator && !explicitCredentials && !cloudRuntime)) return undefined;
  if (process.env.FIREBASE_FIRESTORE_EMULATOR_HOST && !process.env.FIRESTORE_EMULATOR_HOST) {
    process.env.FIRESTORE_EMULATOR_HOST = process.env.FIREBASE_FIRESTORE_EMULATOR_HOST;
  }
  return getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
}

export async function verifyOnlineIdentity(idToken: string): Promise<VerifiedOnlineIdentity | undefined> {
  const app = configuredAdminApp();
  if (!app) return undefined;
  const decoded = await getAuth(app).verifyIdToken(idToken);
  const profile = await getFirestore(app).collection('profiles').doc(decoded.uid).get();
  const nickname = profile.get('nickname');
  if (!profile.exists || profile.get('acceptedPolicyVersion') !== '1' ||
    typeof nickname !== 'string' || !nickname.trim()) return undefined;
  const progression = await getRankedProgress(getFirestore(app), decoded.uid);
  return {
    uid: decoded.uid,
    nickname,
    accountLevel: progression.accountLevel,
    rankTierIndex: progression.tierIndex,
    rankedCooldownUntil: progression.rankedCooldownUntil,
  };
}

export async function loadPartyForQueue(partyId: string): Promise<PartyForQueue | undefined> {
  const app = configuredAdminApp();
  if (!app) return undefined;
  const snapshot = await getFirestore(app).collection('parties').doc(partyId).get();
  if (!snapshot.exists) return undefined;
  const value = snapshot.data();
  if (!value || typeof value.leaderUid !== 'string' ||
    !Array.isArray(value.memberUids) || value.memberUids.length < 1 || value.memberUids.length > 3 ||
    !value.memberUids.every(uid => typeof uid === 'string')) return undefined;
  const progression = await Promise.all(value.memberUids.map(async uid => {
    const memberProgress = await getRankedProgress(getFirestore(app), uid);
    return {
      uid,
      accountLevel: memberProgress.accountLevel,
      rankTierIndex: memberProgress.tierIndex,
      rankedCooldownUntil: memberProgress.rankedCooldownUntil,
    };
  }));
  return { id: snapshot.id, leaderUid: value.leaderUid, memberUids: value.memberUids, progression };
}

export async function persistMatchHistory(
  matchId: string,
  score: { sun: number; moon: number },
  participants: MatchParticipant[],
  mode: MatchMode = 'custom',
  mvpUid?: string,
): Promise<void> {
  const app = configuredAdminApp();
  if (!app) throw new Error('firebase_admin_unavailable');
  await recordOnlineMatch(getFirestore(app), { matchId, score, participants, mode, mvpUid });
}
