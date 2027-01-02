# VOLTA CORE

VoltaCore is a tactical 3v3 Core Rush game. Offline matches use the deterministic local simulation and real bots. Stages 3–5 add custom/casual/ranked online flows, Firebase accounts, social features, and server-authoritative progression. Stage 6 adds a real-state tutorial and training range, selectable Çarşı/Liman maps, display/accessibility settings, and an installable offline PWA shell. Account and online entry remain disabled unless Firebase web configuration and at least one Auth provider are explicitly enabled. This checkout contains no Firebase project credentials, so no online identity or sample leaderboard is fabricated.

## Requirements

- Node.js 20.19 or newer
- npm

## Run locally

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. In another terminal, start the authoritative game server:

```sh
npm run server
```

The server listens on `0.0.0.0:8787` by default and exposes `/healthz`. To use another port or bind address, copy `.env.example` to `.env` and edit the values. `.env` is ignored by Git. For a LAN match, run Vite with `npm run dev -- --host 0.0.0.0`; clients connect to the server using the page hostname and port 8787. Permit those ports in the host firewall as needed.

The online server keeps rooms and matches in memory in a single instance. Restarting it ends live rooms; there is no persistence or production deployment configuration. Use HTTPS/WSS through a TLS-terminating reverse proxy before exposing the game publicly. Configure `VITE_GAME_SERVER_URL` at build time when the WebSocket endpoint is not the page hostname on port 8787.

## Firebase accounts and emulator

Account features use Firebase Anonymous or Google Authentication, Cloud Functions, and Firestore. To enable them, configure the public Firebase web identifiers and provider flags from `.env.example`; also configure `FIREBASE_PROJECT_ID` and a trusted server identity for the WebSocket process. Enable the chosen Auth providers in Firebase and configure authorized domains. The game server verifies the Firebase ID token and requires both an accepted policy version and a claimed nickname before allowing online play. Never put Admin credentials in `VITE_*` variables or commit service-account files.

Blank Firebase identifiers and disabled provider flags keep account and online entry closed. The default repository setup therefore has no working Firebase account or online service. Review the privacy notice and terms, configure retention and backups, and complete legal/security review before any production deployment.

Run the real Auth, Firestore, and Functions emulator suites with:

```sh
npm run test:firebase
```

This command builds the Functions package, starts isolated emulators under the `demo-volta-core` project, and runs account-flow plus Firestore-rules tests. Firebase CLI 16 requires Node.js 22 or newer and JDK 25 or newer for emulator validation; no production project or credentials are used. The Functions package targets Node.js 20, but the emulator uses the local Node runtime, so verify the deployed runtime separately.

Stage 5 behavior is server-owned: ranked needs account level 5 and six human players, never bot fill; a party's highest and lowest rank tiers may differ by at most two. The ranked lobby shows elapsed wait and explicitly says an ETA is unavailable. Repeated intentional ranked exits receive a server-timed cooldown that doubles from 30 seconds to a 10-minute cap; disconnects are not treated as intentional exits, and a blocked queue attempt reports the reason and remaining time. No Firebase credentials means these features remain hidden/closed. Eligible online matches with at least two human participants award 50 Coins for a win or 30 for a loss; solo bot matches and offline matches award nothing. Three missions are selected daily from the seven-task quest pool at midnight in Europe/Istanbul; each pays 100 Coins once, and one unclaimed mission can be rerolled daily. The cosmetic-only catalog contains 16 hero skins, 4 trails, 6 emotes, and 4 frames priced from 500 to 1500 Coins; there are no real-money purchases or gameplay/stat effects.

An eligible online win awards 100 server-side XP and a loss awards 60; every 300 XP grants one account level from a starting level of 1, so level 5 requires 1200 XP. Offline and one-human matches award no XP, Coins, or mastery. Ranked RP is 25 for a win, -18 for a loss, plus 5 for the server-selected MVP (including losses); an explicit in-match leave applies -30 RP instead of a normal result delta. RP floors at zero; falling below a division boundary demotes to 75 RP in the prior division. The monthly UTC season reset floors current RP to half; MMR starts at 1000 and uses Elo K=32, but is never returned to the client. A monthly UTC scheduled Function grants a tier-coded seasonal cosmetic to players on the ended season leaderboard, with a server ledger preventing duplicate grants. Hero mastery grants 10 points per eligible match and 5 more for a win, with badges at 100, 300, and 700 points. The leaderboard exposes only in-game nickname and current-season rank. These rules and their server-owned ledgers are implemented in typed progression rules; do not treat the values as production-tuned until play-tested.

The minimal data model is:

- `profiles/{uid}` and `friendCodes/{code}` store the nickname, reserved unique nickname key, friend code, and policy/age attestations.
- `friendships/{uid}/members/{friendUid}`, `friendRequests/{fromUid_toUid}`, `parties/{partyId}`, `partyMemberships/{uid}`, and hashed, expiring `partyInvites/{tokenHash}` store social and party state.
- `userControls/{uid}/blocked/{targetUid}` and `.../muted/{targetUid}` store safety controls; `reports/{reportId}` stores reason-coded reports.
- `users/{uid}/matchHistory/{matchId}` and `users/{uid}/mastery/{hero}` store server-authored match history and cosmetic hero mastery.
- `rankedProfiles/{uid}`, `wallets/{uid}`, `quests/{uid}/days/{date}`, `inventory/{uid}`, `users/{uid}/seasonRewards/{seasonId}`, `matchResults/{matchId}`, and `economyLedger/{hash}` store competitive state, Coins, daily progress, cosmetics, season awards, and idempotency records.
- `leaderboards/{seasonId}/entries/{uid}` contains the small public seasonal ranking projection (nickname and RP/rank only).

All client Firestore writes are denied. The authenticated user may read only their profile, history, friendship list, safety controls, and parties they belong to; signed-in users can read the limited leaderboard projection. Trusted Functions/Admin code performs writes. Result processing, quest claims, and purchases use transactional server ledgers so retries do not duplicate value. Search, friend requests, party invites, and reports have per-user rate limits of 20, 10, 5, and 5 per minute respectively. Blocking removes an existing friendship and prevents new requests/invites; mute currently prevents accepting that user's party invitations only (there is no voice or free-text chat). Reports are stored for a future moderation process; no staff console or public deletion endpoint is included. In-app account deletion removes the account's related application data and Firebase Auth user; production backup/legal retention must be configured separately.

No Firebase project has been provisioned or deployed. Production rollout requires a project owner to enable the selected Auth providers, deploy Firestore rules/indexes and Functions, provide server-only Admin identity through workload identity or Application Default Credentials, and deploy the WebSocket service behind TLS. Configure region, backup/retention, abuse monitoring, OAuth domains, and deletion behavior for the actual service before enabling the public provider flags.

## Build and verify

```sh
npm test
npm run typecheck
npm run build
npm run build:functions
npm audit --omit=dev
npm run preview
```

## Controls

- Desktop: WASD move, mouse aim/fire, R reload, E interact, 1/2 skills, Q ultimate.
- Touch: left movement stick; right-side fire, reload, interaction, skill, and ultimate buttons. Drag in the play area to aim.
- During a round, hold E at a site to plant or beside a planted Core to defuse. A dead player can tap a map point to send their once-per-round Echo.
- The home screen offers a replayable 90-second tutorial, a skippable onboarding choice, and a no-reward training range with stationary BOT targets. Tutorial steps use local simulation state for movement, hits, skill casts, and Core planting.
- Çarşı and Liman use their own 21×31 layouts, spawns, sites, visibility, collision, and callouts. Settings include team-color patterns, reduced visual effects, and synthesized sound on/off.

## Installable offline app and TWA preparation

The production build includes a standalone landscape manifest, standard/maskable SVG artwork, and a service worker that precaches the built app shell. Run `npm run build` followed by `npm run preview` over localhost or an HTTPS origin, open the app once, and use the browser's install flow when offered. Offline reload and physical-device behavior still require manual verification; the development server intentionally does not register the production worker.

`twa/README.md` documents the Android Trusted Web Activity preparation steps. No Android package ID, signing key, certificate fingerprint, `assetlinks.json`, or Play Console release configuration is invented or included.

## Stage scope

Stages 1–6 are implemented in code: offline bots, all eight heroes, local-network online play, gated Firebase account/social features, server-authoritative ranked progression, tutorial/training, Liman, accessibility settings, and the offline PWA shell. Firebase remains unconfigured. Physical-device/emulator installation, offline reload, small-screen/landscape review, target-device performance profiling, and TWA signing/release steps are still manual and are not marked complete. Stage 7 has not started. See `PROGRESS.md` for current validation evidence and the remaining gate.
