# VOLTA CORE

VoltaCore is a tactical 3v3 Core Rush game. Offline matches use the deterministic local simulation and real bots. Stages 3–4 add custom rooms, casual matches, and Firebase-backed account/social flows. Account and online entry remain disabled unless Firebase web configuration and at least one Auth provider are explicitly enabled. This checkout contains no Firebase project credentials. Ranked play and online rewards are not exposed.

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

The minimal data model is:

- `profiles/{uid}` and `friendCodes/{code}` store the nickname, reserved unique nickname key, friend code, and policy/age attestations.
- `friendships/{uid}/members/{friendUid}`, `friendRequests/{fromUid_toUid}`, `parties/{partyId}`, `partyMemberships/{uid}`, and hashed, expiring `partyInvites/{tokenHash}` store social and party state.
- `userControls/{uid}/blocked/{targetUid}` and `.../muted/{targetUid}` store safety controls; `reports/{reportId}` stores reason-coded reports.
- `users/{uid}/matchHistory/{matchId}` stores server-authored match results. Economy, inventory, and aggregate result collections are not client-writable.

All client Firestore writes are denied. The authenticated user may read only their profile, history, friendship list, safety controls, and parties they belong to. Trusted Functions/Admin code performs writes. Search, friend requests, party invites, and reports have per-user rate limits of 20, 10, 5, and 5 per minute respectively. Blocking removes an existing friendship and prevents new requests/invites; mute currently prevents accepting that user's party invitations only (there is no voice or free-text chat). Reports are stored for a future moderation process; no staff console or public deletion endpoint is included. In-app account deletion removes the account's related application data and Firebase Auth user; production backup/legal retention must be configured separately.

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

## Stage scope

Stages 1–4 are implemented in code: offline bots, all eight heroes, local-network online play, and gated Firebase account/social features. Stage 4 has not been production-configured; ranked, progression/rewards, other maps, tutorial, PWA, and release deployment are not exposed. See `PROGRESS.md` for verified gate evidence and remaining manual checks.
