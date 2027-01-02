import { useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  accountAction,
  progressionAction,
  type AccountProfile,
  type AccountSummary,
  type FriendSummary,
  type LeaderboardSummary,
  type PlayerSearchResult,
  type ProgressionSummary,
} from './account-service';
import type { DailyQuestId } from '../shared/progression';
import { dailyQuestDay } from '../shared/progression';
import { auth } from './firebase-client';
import { guestAuthEnabled, googleAuthEnabled } from './firebase-config';
import { accountCopy } from './account-copy';

interface AccountPanelProps {
  language: 'tr' | 'en';
  user: User | null;
  isPartyReady: boolean;
  onlineError?: string;
  onProfile: (profile: AccountProfile | null) => void;
  onBack: () => void;
  onToggleLanguage: () => void;
  onOpenLegal: (kind: 'privacy' | 'terms') => void;
  onPrepareParty: () => Promise<void>;
  onQueueParty: (partyId: string) => void;
  onQueueRankedParty: (partyId: string) => void;
}

function messageFor(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return `${fallback} (${error.message})`;
  return fallback;
}

function inviteToken(value: string): string {
  try {
    return new URL(value).searchParams.get('partyInvite') ?? value.trim();
  } catch {
    return value.trim();
  }
}

export function AccountPanel({
  language, user, isPartyReady, onlineError, onProfile, onBack, onToggleLanguage, onOpenLegal, onPrepareParty, onQueueParty,
  onQueueRankedParty,
}: AccountPanelProps) {
  const text = accountCopy[language];
  const [summary, setSummary] = useState<AccountSummary | null>(null);
  const [progression, setProgression] = useState<ProgressionSummary | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardSummary | null>(null);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [policiesConfirmed, setPoliciesConfirmed] = useState(false);
  const [nickname, setNickname] = useState('');
  const [query, setQuery] = useState('');
  const [searchResult, setSearchResult] = useState<PlayerSearchResult | null | undefined>();
  const [partyInviteInput, setPartyInviteInput] = useState('');
  const [inviteLink, setInviteLink] = useState('');
  const [reportReason, setReportReason] = useState<'cheating' | 'harassment' | 'griefing' | 'other'>('other');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  async function refresh(): Promise<AccountSummary> {
    const next = await accountAction<AccountSummary>({ action: 'summary' });
    setSummary(next);
    onProfile(next.profile);
    return next;
  }

  async function refreshProgression(): Promise<void> {
    const [nextProgression, nextLeaderboard] = await Promise.all([
      progressionAction<ProgressionSummary>({ action: 'summary' }),
      progressionAction<LeaderboardSummary>({ action: 'leaderboard' }),
    ]);
    setProgression(nextProgression);
    setLeaderboard(nextLeaderboard);
  }

  useEffect(() => {
    let cancelled = false;
    setSummary(null);
    setProgression(null);
    setLeaderboard(null);
    onProfile(null);
    if (user) {
      setBusy(true);
      void accountAction<AccountProfile>({ action: 'initialize' })
        .then(() => accountAction<AccountSummary>({ action: 'summary' }))
        .then(next => {
          if (cancelled) return;
          setSummary(next);
          onProfile(next.profile);
          const pendingInvite = new URLSearchParams(window.location.search).get('partyInvite');
          if (pendingInvite) setPartyInviteInput(pendingInvite);
          void refreshProgression().catch(reason => {
            if (!cancelled) setError(messageFor(reason, text.error));
          });
        })
        .catch(reason => {
          if (!cancelled) setError(messageFor(reason, text.error));
        })
        .finally(() => { if (!cancelled) setBusy(false); });
    }
    return () => { cancelled = true; };
  }, [user, onProfile, text.error]);

  async function run<T>(operation: () => Promise<T>, success?: string): Promise<T | undefined> {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const result = await operation();
      if (success) setStatus(success);
      return result;
    } catch (reason) {
      setError(messageFor(reason, text.error));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function continueWith(provider: 'guest' | 'google'): Promise<void> {
    if (!ageConfirmed || !policiesConfirmed) return;
    const credential = provider === 'guest'
      ? await run(() => signInAnonymously(auth))
      : await run(() => signInWithPopup(auth, new GoogleAuthProvider()));
    if (credential?.user) {
      const initialized = await run(() => accountAction<AccountProfile>({ action: 'initialize' }));
      if (initialized) await run(() => accountAction({
        action: 'acceptPolicies', policyVersion: '1', ageConfirmed: true,
      }));
      await run(() => refresh());
    }
  }

  async function claimNickname(): Promise<void> {
    await run(async () => {
      const next = await accountAction<AccountSummary>({ action: 'claimNickname', nickname });
      setSummary(next);
      onProfile(next.profile);
      return next;
    }, text.success);
  }

  async function searchPlayer(): Promise<void> {
    const result = await run(() => accountAction<PlayerSearchResult | null>({
      action: 'searchPlayer', query,
    }));
    if (result !== undefined) setSearchResult(result ?? null);
  }

  async function sendFriendRequest(): Promise<void> {
    if (!searchResult) return;
    const result = await run(() => accountAction({ action: 'sendFriendRequest', friendCode: searchResult.friendCode }), text.success);
    if (result) {
      setSearchResult(null);
      await run(() => refresh());
    }
  }

  async function respond(requestId: string, accept: boolean): Promise<void> {
    const result = await run(() => accountAction({ action: 'respondFriendRequest', requestId, accept }), text.success);
    if (result) await run(() => refresh());
  }

  async function setControl(targetUid: string, control: 'block' | 'mute', enabled: boolean): Promise<void> {
    const result = await run(() => accountAction({ action: 'setControl', targetUid, control, enabled }), text.success);
    if (result) await run(() => refresh());
  }

  async function createParty(): Promise<void> {
    const result = await run(() => accountAction<{ partyId: string }>({ action: 'createParty' }), text.success);
    if (result) await run(() => refresh());
  }

  async function createInvite(): Promise<void> {
    const invite = await run(() => accountAction<{ token: string; expiresAt: string }>({ action: 'createPartyInvite' }));
    if (!invite) return;
    const url = new URL(window.location.href);
    url.searchParams.set('partyInvite', invite.token);
    const link = url.toString();
    setInviteLink(link);
    try {
      await navigator.clipboard.writeText(link);
      setStatus(`${text.success} ${new Date(invite.expiresAt).toLocaleTimeString(language)}`);
    } catch {
      setStatus(text.copyInvite);
    }
  }

  async function acceptInvite(): Promise<void> {
    const token = inviteToken(partyInviteInput);
    const result = await run(() => accountAction<{ partyId: string }>({ action: 'acceptPartyInvite', token }), text.success);
    if (result) {
      setPartyInviteInput('');
      setInviteLink('');
      window.history.replaceState({}, '', window.location.pathname);
      await run(() => refresh());
    }
  }

  async function reportPlayer(targetUid: string): Promise<void> {
    const result = await run(() => accountAction({
      action: 'reportPlayer', targetUid, reason: reportReason,
    }), text.success);
    if (result) await run(() => refresh());
  }

  async function deleteAccount(): Promise<void> {
    if (deleteConfirmation !== 'DELETE') return;
    const result = await run(() => accountAction<{ deleted: boolean }>({
      action: 'deleteAccount', confirmation: 'DELETE',
    }));
    if (result?.deleted) await run(() => signOut(auth), text.success);
  }

  async function claimQuest(questId: DailyQuestId): Promise<void> {
    const idempotencyKey = `quest:${dailyQuestDay()}:${questId}`;
    const result = await run(() => progressionAction({
      action: 'claimQuest', questId, idempotencyKey,
    }), text.success);
    if (result) await run(async () => { await refreshProgression(); return true; });
  }

  async function rerollQuest(questId: DailyQuestId): Promise<void> {
    const result = await run(() => progressionAction({
      action: 'rerollQuest', questId,
    }), text.success);
    if (result) await run(async () => { await refreshProgression(); return true; });
  }

  async function purchase(itemId: string): Promise<void> {
    const result = await run(() => progressionAction({
      action: 'purchase', itemId, idempotencyKey: `purchase:${itemId}`,
    }), text.success);
    if (result) await run(async () => { await refreshProgression(); return true; });
  }

  const consented = summary?.profile.acceptedPolicyVersion === '1';
  const readyForOnline = Boolean(user && summary?.profile.nickname && consented);
  const party = summary?.party;

  return (
    <main className="home-shell account-shell">
      <header className="topline">
        <button className="text-button" onClick={onBack}>← {text.back}</button>
        <div className="offline-pill"><i />{text.title}</div>
        <div className="home-header-actions">
          <span className="wordmark">V<span>·</span>C</span>
          <button className="language-toggle" onClick={onToggleLanguage}>{language.toUpperCase()} / {language === 'tr' ? 'EN' : 'TR'}</button>
        </div>
      </header>
      <section className="hero-intro account-intro">
        <div className="eyebrow">{text.signIn}<span>STAGE 4</span></div>
        <h1>{text.title}<span className="title-dot">.</span></h1>
      </section>
      <section className="online-panel account-panel" aria-busy={busy}>
        {!user && <>
          <label className="account-check"><input type="checkbox" checked={ageConfirmed} onChange={event => setAgeConfirmed(event.target.checked)} />{text.ageGate}</label>
          <label className="account-check"><input type="checkbox" checked={policiesConfirmed} onChange={event => setPoliciesConfirmed(event.target.checked)} />
            <span>{text.consent} <button className="inline-link" onClick={() => onOpenLegal('terms')}>{text.terms}</button> · <button className="inline-link" onClick={() => onOpenLegal('privacy')}>{text.privacy}</button></span>
          </label>
          {ageConfirmed && !policiesConfirmed && <p className="account-note">{text.consentNeeded}</p>}
          {!guestAuthEnabled && !googleAuthEnabled && <p className="account-note">{text.noProviders}</p>}
          {guestAuthEnabled && <button className="primary-button" disabled={busy || !ageConfirmed || !policiesConfirmed} onClick={() => void continueWith('guest')}>{text.guest}<span className="button-arrow">↗</span></button>}
          {googleAuthEnabled && <button className="secondary-button" disabled={busy || !ageConfirmed || !policiesConfirmed} onClick={() => void continueWith('google')}>{text.google}</button>}
        </>}
        {user && !summary && <p className="network-status">{text.loading}</p>}
        {user && summary && !consented && <>
          <p className="account-note">{text.consentNeeded}</p>
          <div className="account-actions">
            <button className="inline-link" onClick={() => onOpenLegal('terms')}>{text.terms}</button>
            <button className="inline-link" onClick={() => onOpenLegal('privacy')}>{text.privacy}</button>
          </div>
          <button className="primary-button" disabled={busy} onClick={() => void run(async () => {
            await accountAction({ action: 'acceptPolicies', policyVersion: '1', ageConfirmed: true });
            await refresh();
          }, text.success)}>{text.acceptPolicies}<span className="button-arrow">✓</span></button>
        </>}
        {user && summary && consented && !summary.profile.nickname && <>
          <h2>{text.nicknameTitle}</h2>
          <label className="account-field">{text.nickname}
            <input autoComplete="nickname" maxLength={16} value={nickname}
              onChange={event => setNickname(event.target.value.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 16))} />
          </label>
          <p className="account-note">{text.nicknameHint}</p>
          <button className="primary-button" disabled={busy || nickname.length < 3} onClick={() => void claimNickname()}>{text.nicknameTitle}<span className="button-arrow">↗</span></button>
        </>}
        {user && readyForOnline && summary && <>
          <section className="account-section">
            <h2>{text.profile}</h2>
            <div className="account-profile"><b>{summary.profile.nickname}</b><span>{text.friendCode}: <strong>{summary.profile.friendCode}</strong></span></div>
            <h3>{text.history}</h3>
            {summary.history.length ? summary.history.map(match =>
              <div className="account-list-row" key={match.matchId}>
                <b>{match.result === 'win' ? (language === 'tr' ? 'ZAFER' : 'WIN') : (language === 'tr' ? 'MAĞLUBİYET' : 'LOSS')}</b>
                <span>{match.score.sun} : {match.score.moon}</span>
                <small>{match.completedAt ? new Date(match.completedAt).toLocaleDateString(language) : ''}</small>
              </div>) : <p className="account-note">{text.noHistory}</p>}
          </section>
          {progression && <section className="account-section">
            <h2>{text.progression}</h2>
            <div className="account-profile">
              <span>{text.level}: <strong>{progression.accountLevel}</strong></span>
              <span>{text.rank}: <strong>{progression.rank.tier} {progression.rank.division ?? ''} {progression.rank.points} RP</strong></span>
              <span>{text.coins}: <strong>{progression.coins}</strong></span>
              <span>{text.season}: <strong>{progression.seasonId}</strong></span>
            </div>
            <h3>{text.quests}</h3>
            {progression.rerollUsed && <p className="account-note">{text.rerollUsed}</p>}
            {progression.quests.map(quest => (
              <div className="account-list-row" key={quest.id}>
                <b>{quest.id}</b><span>{quest.progress}/{quest.target}</span>
                <button className="secondary-button" disabled={busy || quest.claimed || quest.progress < quest.target}
                  onClick={() => void claimQuest(quest.id)}>
                  {quest.claimed ? text.owned : text.claimQuest}
                </button>
                <button className="secondary-button" disabled={busy || progression.rerollUsed || quest.claimed}
                  onClick={() => void rerollQuest(quest.id)}>{text.rerollQuest}</button>
              </div>))}
            <h3>{text.shop}</h3>
            {progression.cosmetics.map(item => {
              const owned = progression.inventory.includes(item.id);
              return <div className="account-list-row" key={item.id}>
                <b>{item.kind} · {item.id}</b><span>{item.price} {text.coins}</span>
                <button className="secondary-button" disabled={busy || owned || progression.coins < item.price}
                  onClick={() => void purchase(item.id)}>{owned ? text.owned : text.buy}</button>
              </div>;
            })}
            <h3>{text.leaderboard} · {text.season} {leaderboard?.seasonId}</h3>
            {leaderboard?.entries.map((entry, index) => (
              <div className="account-list-row" key={`${entry.nickname}-${index}`}>
                <b>{index + 1}. {entry.nickname}</b>
                <span>{entry.rank} {entry.division ?? ''} · {entry.totalRp} RP</span>
              </div>))}
            <h3>{text.seasonRewards}</h3>
            {progression.seasonRewards.length
              ? progression.seasonRewards.map(reward => (
                <div className="account-list-row" key={reward.seasonId}>
                  <b>{reward.cosmeticId}</b><span>{reward.rank} · {reward.seasonId}</span>
                </div>))
              : <p className="account-note">{text.noSeasonRewards}</p>}
            <h3>{text.mastery}</h3>
            {progression.mastery.map(item => (
              <div className="account-list-row" key={item.hero}>
                <b>{item.hero}</b>
                <span>{item.points} {text.masteryPoints} · {text.masteryBadge}: {item.badge}</span>
              </div>))}
          </section>}
          <section className="account-section">
            <h2>{text.friends}</h2>
            <div className="account-search">
              <input aria-label={text.search} placeholder={text.search} value={query} maxLength={32}
                onChange={event => setQuery(event.target.value.slice(0, 32))} />
              <button className="secondary-button" disabled={busy || query.trim().length < 3} onClick={() => void searchPlayer()}>{text.find}</button>
            </div>
            {searchResult === null && <p className="account-note">{text.noPlayer}</p>}
            {searchResult && <>
              <div className="account-list-row"><b>{searchResult.nickname}</b><span>{searchResult.friendCode}</span>
                <button className="secondary-button" disabled={busy} onClick={() => void sendFriendRequest()}>{text.add}</button>
              </div>
              <div className="account-actions">
                <button className="inline-link" onClick={() => void setControl(searchResult.uid, 'block', !summary.blockedUids.includes(searchResult.uid))}>
                  {summary.blockedUids.includes(searchResult.uid) ? text.unblock : text.block}
                </button>
                <button className="inline-link" onClick={() => void setControl(searchResult.uid, 'mute', !summary.mutedUids.includes(searchResult.uid))}>
                  {summary.mutedUids.includes(searchResult.uid) ? text.unmute : text.mute}
                </button>
                <button className="inline-link" onClick={() => void reportPlayer(searchResult.uid)}>{text.report}</button>
              </div>
            </>}
            <h3>{text.incoming}</h3>
            {summary.incomingRequests.map(request => <div className="account-list-row" key={request.id}>
              <b>{request.nickname}</b><button className="secondary-button" disabled={busy} onClick={() => void respond(request.id, true)}>{text.accept}</button>
              <button className="secondary-button" disabled={busy} onClick={() => void respond(request.id, false)}>{text.decline}</button>
            </div>)}
            {summary.friends.map((friend: FriendSummary) => <div className="account-friend" key={friend.uid}>
              <div className="account-list-row"><b>{friend.nickname}</b><span>{friend.friendCode}</span>
                <button className="secondary-button" disabled={busy} onClick={() =>
                  void run(() => accountAction({ action: 'removeFriend', targetUid: friend.uid }), text.success).then(result => result && refresh())}>{text.remove}</button>
              </div>
              <div className="account-actions">
                <button className="inline-link" onClick={() => void setControl(friend.uid, 'block', !summary.blockedUids.includes(friend.uid))}>
                  {summary.blockedUids.includes(friend.uid) ? text.unblock : text.block}
                </button>
                <button className="inline-link" onClick={() => void setControl(friend.uid, 'mute', !summary.mutedUids.includes(friend.uid))}>
                  {summary.mutedUids.includes(friend.uid) ? text.unmute : text.mute}
                </button>
                <button className="inline-link" onClick={() => void reportPlayer(friend.uid)}>{text.report}</button>
              </div>
            </div>)}
            <label className="account-field">{text.reportReason}
              <select value={reportReason} onChange={event => setReportReason(event.target.value as typeof reportReason)}>
                {(['cheating', 'harassment', 'griefing', 'other'] as const).map(reason =>
                  <option key={reason} value={reason}>{text[reason]}</option>)}
              </select>
            </label>
          </section>
          <section className="account-section">
            <h2>{text.party}</h2>
            {!party && <button className="secondary-button" disabled={busy} onClick={() => void createParty()}>{text.createParty}</button>}
            {party && <>
              <div className="online-roster">{party.members.map(member => <div className="online-roster-entry" key={member.uid}>
                <b>{member.nickname}</b>{party.leaderUid === member.uid && <small>{text.leader}</small>}
              </div>)}</div>
              {party.leaderUid === user.uid && <button className="secondary-button" disabled={busy || party.memberUids.length >= 3} onClick={() => void createInvite()}>{text.invite}</button>}
              {party.leaderUid === user.uid && <button className="primary-button" disabled={busy || !isPartyReady} onClick={() => onQueueParty(party.id)}>{text.queue}<span className="button-arrow">↗</span></button>}
              {party.leaderUid === user.uid && <button className="secondary-button"
                disabled={busy || !isPartyReady || !progression || progression.accountLevel < 5}
                onClick={() => onQueueRankedParty(party.id)}>{text.rankedQueue}</button>}
              <p className="account-note">{isPartyReady ? text.readyDone : text.waitingParty}</p>
              <button className="secondary-button" disabled={busy} onClick={() => void onPrepareParty().then(() => setStatus(text.readyDone)).catch(reason => setError(messageFor(reason, text.error)))}>
                {isPartyReady ? text.readyDone : text.ready}
              </button>
              <button className="inline-link" onClick={() => void run(() => accountAction({ action: 'leaveParty' }), text.success).then(result => result && refresh())}>{text.leaveParty}</button>
            </>}
            <div className="account-search">
              <input aria-label={text.invitation} placeholder={text.invitation} value={partyInviteInput}
                onChange={event => setPartyInviteInput(event.target.value)} />
              <button className="secondary-button" disabled={busy || !partyInviteInput.trim()} onClick={() => void acceptInvite()}>{text.acceptInvite}</button>
            </div>
            {inviteLink && <input className="account-invite-link" readOnly value={inviteLink} aria-label={text.invitation} onFocus={event => event.currentTarget.select()} />}
          </section>
          <section className="account-section">
            <h2>{text.safety}</h2>
            <div className="account-actions">
              <button className="inline-link" onClick={() => onOpenLegal('privacy')}>{text.privacy}</button>
              <button className="inline-link" onClick={() => onOpenLegal('terms')}>{text.terms}</button>
            </div>
            <p className="account-note">{text.deleteHint}</p>
            <input className="account-delete-confirm" aria-label={text.deleteConfirm} placeholder={text.deleteConfirm}
              value={deleteConfirmation} onChange={event => setDeleteConfirmation(event.target.value)} />
            <button className="danger-button" disabled={busy || deleteConfirmation !== 'DELETE'} onClick={() => void deleteAccount()}>{text.confirmDelete}</button>
          </section>
          <button className="secondary-button" disabled={busy} onClick={() => void run(() => signOut(auth), text.success)}>{text.signOut}</button>
        </>}
        {status && <p className="account-status" role="status">{status}</p>}
        {onlineError && <p className="network-error" role="alert">{onlineError}</p>}
        {error && <p className="network-error" role="alert">{error}</p>}
      </section>
    </main>
  );
}
