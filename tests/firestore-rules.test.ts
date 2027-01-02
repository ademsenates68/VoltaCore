import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

const emulatorAvailable = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const projectId = 'demo-volta-core';
let environment: RulesTestEnvironment;

describe.skipIf(!emulatorAvailable)('Firestore security rules', () => {
  beforeAll(async () => {
    environment = await initializeTestEnvironment({
      projectId,
      firestore: {
        host: '127.0.0.1',
        port: 8080,
        rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'),
      },
    });
    await environment.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await Promise.all([
        setDoc(doc(db, 'profiles/alice'), { nickname: 'Alice', friendCode: '23456789' }),
        setDoc(doc(db, 'profiles/bob'), { nickname: 'Bob', friendCode: 'ABCDEFGH' }),
        setDoc(doc(db, 'users/alice/matchHistory/match-one'), {
          result: 'win', score: { sun: 5, moon: 2 }, coins: 50, rp: 25,
        }),
        setDoc(doc(db, 'friendships/alice/members/bob'), { friendUid: 'bob' }),
        setDoc(doc(db, 'parties/party-one'), { memberUids: ['alice', 'bob'], leaderUid: 'alice' }),
        setDoc(doc(db, 'userControls/alice/blocked/bob'), { createdAt: 1 }),
        setDoc(doc(db, 'reports/report-one'), { reporterUid: 'alice', targetUid: 'bob' }),
        setDoc(doc(db, 'matchResults/match-one'), { winner: 'sun', coins: 50 }),
        setDoc(doc(db, 'inventory/alice'), { items: ['item-one'] }),
        setDoc(doc(db, 'leaderboards/2027-01/entries/alice'), {
          uid: 'alice', nickname: 'Alice', totalRp: 100, rank: 'Çaylak',
        }),
      ]);
    });
  });

  afterAll(async () => {
    await environment?.cleanup();
  });

  it('limits profiles and private collections to their owner or party members', async () => {
    const alice = environment.authenticatedContext('alice').firestore();
    const bob = environment.authenticatedContext('bob').firestore();
    await assertSucceeds(getDoc(doc(alice, 'profiles/alice')));
    await assertFails(getDoc(doc(alice, 'profiles/bob')));
    await assertSucceeds(getDocs(collection(alice, 'friendships/alice/members')));
    await assertFails(getDocs(collection(alice, 'friendships/bob/members')));
    await assertSucceeds(getDoc(doc(bob, 'parties/party-one')));
    await assertSucceeds(getDoc(doc(bob, 'leaderboards/2027-01/entries/alice')));
    await assertFails(getDoc(doc(alice, 'reports/report-one')));
  });

  it('rejects every client write to profile, history, social, reports, and economy data', async () => {
    const alice = environment.authenticatedContext('alice').firestore();
    await assertFails(updateDoc(doc(alice, 'profiles/alice'), { nickname: 'Changed' }));
    await assertFails(setDoc(doc(alice, 'profiles/alice'), { coins: 999999 }, { merge: true }));
    await assertFails(updateDoc(doc(alice, 'users/alice/matchHistory/match-one'), { result: 'loss' }));
    await assertFails(setDoc(doc(alice, 'friendships/alice/members/attacker'), { friendUid: 'attacker' }));
    await assertFails(setDoc(doc(alice, 'parties/party-one'), { memberUids: ['alice'] }, { merge: true }));
    await assertFails(setDoc(doc(alice, 'reports/fake-report'), { targetUid: 'bob' }));
    await assertFails(setDoc(doc(alice, 'matchResults/fake-match'), { winner: 'moon' }));
    await assertFails(setDoc(doc(alice, 'rankedProfiles/alice'), { rp: 999, mmr: 999 }));
    await assertFails(setDoc(doc(alice, 'wallets/alice'), { coins: 999999 }));
    await assertFails(setDoc(doc(alice, 'rewards/alice'), { coins: 999999 }));
    await assertFails(setDoc(doc(alice, 'inventory/alice'), { items: ['paid-item'] }));
    await assertFails(setDoc(doc(alice, 'leaderboards/2027-01/entries/attacker'), {
      uid: 'attacker', nickname: 'Fake', totalRp: 999999,
    }));
    await assertFails(setDoc(doc(alice, 'userControls/alice/blocked/bob'), { blocked: false }));
  });
});
