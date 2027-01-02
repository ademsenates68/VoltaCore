import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase-client';
import type { CosmeticItem, DailyQuestId, MasteryBadge, RankPosition } from '../shared/progression';

export interface AccountProfile {
  friendCode: string;
  nickname: string | null;
  createdAt: string;
  acceptedPolicyVersion?: string;
}

export interface FriendSummary {
  uid: string;
  nickname: string;
  friendCode: string;
}

export interface FriendRequestSummary {
  id: string;
  uid: string;
  nickname: string;
  friendCode: string;
}

export interface MatchHistorySummary {
  matchId: string;
  result: 'win' | 'loss';
  score: { sun: number; moon: number };
  completedAt: string;
}

export interface PartySummary {
  id: string;
  leaderUid: string;
  memberUids: string[];
  members: FriendSummary[];
}

export interface AccountSummary {
  profile: AccountProfile;
  friends: FriendSummary[];
  incomingRequests: FriendRequestSummary[];
  party: PartySummary | null;
  history: MatchHistorySummary[];
  blockedUids: string[];
  mutedUids: string[];
}

export interface ProgressionSummary {
  accountLevel: number;
  totalRp: number;
  seasonId: string;
  tierIndex: number;
  rank: RankPosition;
  coins: number;
  rerollUsed: boolean;
  quests: Array<{
    id: DailyQuestId;
    target: number;
    progress: number;
    claimed: boolean;
    reward: number;
  }>;
  cosmetics: readonly CosmeticItem[];
  inventory: string[];
  mastery: Array<{ hero: string; points: number; badge: MasteryBadge }>;
  seasonRewards: Array<{ seasonId: string; cosmeticId: string; rank: string }>;
}

export interface LeaderboardSummary {
  seasonId: string;
  entries: Array<{
    nickname: string;
    totalRp: number;
    rank: string;
    division: string | null;
    points: number;
  }>;
}

export interface PlayerSearchResult {
  uid: string;
  nickname: string;
  friendCode: string;
}

export type AccountAction =
  | { action: 'initialize' }
  | { action: 'acceptPolicies'; policyVersion: '1'; ageConfirmed: true }
  | { action: 'claimNickname'; nickname: string }
  | { action: 'summary' }
  | { action: 'searchPlayer'; query: string }
  | { action: 'sendFriendRequest'; friendCode: string }
  | { action: 'respondFriendRequest'; requestId: string; accept: boolean }
  | { action: 'removeFriend'; targetUid: string }
  | { action: 'setControl'; targetUid: string; control: 'block' | 'mute'; enabled: boolean }
  | { action: 'createParty' }
  | { action: 'createPartyInvite' }
  | { action: 'acceptPartyInvite'; token: string }
  | { action: 'leaveParty' }
  | { action: 'reportPlayer'; targetUid: string; reason: 'cheating' | 'harassment' | 'griefing' | 'other'; matchId?: string }
  | { action: 'deleteAccount'; confirmation: 'DELETE' };

export type ProgressionAction =
  | { action: 'summary' }
  | { action: 'leaderboard' }
  | { action: 'claimQuest'; questId: DailyQuestId; idempotencyKey: string }
  | { action: 'rerollQuest'; questId: DailyQuestId }
  | { action: 'purchase'; itemId: string; idempotencyKey: string };

export async function accountAction<T>(request: AccountAction): Promise<T> {
  const callable = httpsCallable<AccountAction, T>(functions, 'accountAction');
  const response = await callable(request);
  return response.data;
}

export async function progressionAction<T>(request: ProgressionAction): Promise<T> {
  const callable = httpsCallable<ProgressionAction, T>(functions, 'progressionAction');
  const response = await callable(request);
  return response.data;
}
