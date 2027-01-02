# VoltaCore progress

## Current scope

Stages 1–6 from `GAME_SPEC.md` are implemented in code; Stage 6 automated checks and a local desktop-browser smoke check pass. Its physical install/offline/performance gate is still open, and Stage 7 has not started. Firebase production configuration, Google OAuth, legal review, and phone play-testing remain manual items.

## Stage 1 — Offline 3v3 bot match

Status: implemented and locally verified. Automated gameplay gate passed; physical phone play-test remains a manual item.

### Evidence recorded

- The starting repository had only `README.md` and no application manifest, source tree, or test suite.
- The full supplied `GAME_SPEC.md` was copied to the repository root; its SHA-256 matches the attachment (`76697B011804D0E5CDD599CC6CA233A08852C7354551A0B2EF351D08BD5C3223`).
- `.github/copilot-instructions.md` was created with 15 lines before gameplay implementation.
- The app is a local React/TypeScript/Phaser game. It contains no account, Firebase, matchmaking, server, or remote asset requirement; all UI and game assets are local.
- The production app defers loading Phaser and the battle scene until the player starts a match, and surfaces a loading error rather than silently failing.
- Live browser verification on the local app showed the hero-selection screen, a running 16:9 match canvas, round timer/score/objective/HUD, and all five bots labeled BOT. The temporary dev server was local-only.
- Merge-base review found and fixed smoke not blocking sight or shots, hidden enemy deployables rendered outside team vision, unbalanced side assignment on a fifth round, invalid SIS ultimate charge consumption, KILIT wall input suppressing a simultaneous shot, and turret fire/shots not respecting turret line of sight/health. Dead bots now use their once-per-round Echo when a teammate remains alive.
- Fire feedback now includes a direction-aware muzzle flash, subtle camera recoil, shooter hit confirmation, precision-colored damage, and optional precision audio/haptics. Gameplay tuning is centralized in the typed balance module.
- Automated gameplay coverage includes map dimensions and visibility, smoke/wall obstruction, hidden deployable filtering, turret obstruction and destruction, preparation movement bounds, ordinary/precision damage feedback, plant/defuse/timeout/wipes, Core drop and pickup, ability targeting, Echo use, and bot setup.
- Stage 1 gameplay coverage remains in the full suite; see the current combined test result under Stage 2.

### Gate checklist

- [x] App starts and a local 3v3 match starts; simulation tests cover round outcomes.
- [x] Movement, aiming/firing inputs, reload, damage, precision hits, collision, shared visibility, and Çarşı are implemented; focused tests cover core rules and map dimensions.
- [x] Core pickup/drop, plant, defuse, timeout, wipe outcomes, Echo, and KOR/SIS/KILIT abilities/selections are implemented; covered by simulation tests.
- [x] BOT labels, objective HUD, timer, score, HUD, results/restart, and no fake online options are implemented.
- [x] Automated tests and production build pass. The app has no external runtime service or asset dependency.
- [ ] Player-facing Stage 1 gameplay has been tried on a phone.

### Known limitations

- A phone play-test requires a person/device and has not been performed.
- Firebase, online features, and credentials are intentionally excluded from Stage 1.

## Commands and results

- `npm test` — passed (2 files, 21 tests).
- `npm run typecheck` — passed.
- `npm run build` — passed; Vite emitted a bundle-size advisory for the dynamically loaded Phaser chunk.
- `npm audit` — 0 vulnerabilities.
- Browser: local app loaded; start button opened a live 16:9 match canvas with 5 BOT roster entries and active HUD. This was a desktop browser check, not a phone play-test.
- Merge-base PR review added focused regression tests for smoke LOS, hidden enemy effect visibility, final-round side balance, turret behavior, invalid skill inputs, precision-hit feedback, and bot Echo. Phone device verification remains a separate unchecked manual item.

## Stage 2 — Remaining heroes and bots

Status: implemented; automated Stage 2 gate passed. No Stage 3 functionality is included.

### Evidence recorded

- Added ATMACA, DEMIR, UMAY, VEGA, and BORA to the typed `BALANCE` source with their weapon/passive/skill/ultimate values, range/cooldown/charge limits, and bot difficulty/composition tuning.
- Added deterministic abilities and passive effects, including scan/shock/reveal, shield/charge/earthquake, healing/wind/revive, charged rifle/backstep/ice mines/ray, and third-orb splash/lightning/vortex/storm. Ability effects use warning telegraphs and team visibility; UMAY revive channel progress is shown at the ally body.
- Added 20-second hero selection with timeout locking, unique heroes within a team, legal cross-team mirrors, composition guidance/warnings, and Easy/Normal/Hard bot settings.
- Bots use visibility-limited targets, role-aware abilities, difficulty pacing, Echo, Core carry/plant, and retake behavior. The bot planting test keeps a distant stunned defender alive so round elimination does not prematurely reset the plant.
- Local browser check: selected VEGA, verified the roster remained unique with the existing SIS/UMAY bots, confirmed the draft, and observed transition into preparation. This was not a phone-device test.
- `npm test -- --run` passed: 3 test files, 30 tests, including hero ability/passive outcomes, cancellation, team filtering, warning visibility, bot skill use, objective behavior, and draft timeout/uniqueness.
- `npm run typecheck` passed. `npm run build` passed; Vite still reports the dynamically loaded Phaser chunk above its 500 kB advisory threshold (1,208.43 kB minified, 332.40 kB gzip).

### Stage 2 gate checklist

- [x] All eight heroes use the typed balance module; team duplicates are prevented while cross-team mirrors remain valid.
- [x] 20-second draft timeout, composition recommendations/warnings, and difficulty selection are implemented.
- [x] New hero passives, skills, ultimates, cooldowns, charge consumption, cast cancellation, representative range/team validation, and visible warning effects have focused automated coverage.
- [x] Bot skill usage across all five added heroes, difficulty pacing, visibility-limited target choice, Echo, Core plant, and retake behavior are covered.
- [x] Local UI draft/confirm/preparation flow checked; no online, matchmaking, reward, account, or Firebase behavior was added.

## Current combined validation

- `npm test -- --run` — passed (3 files, 30 tests).
- `npm run typecheck` — passed.
- `npm run build` — passed; Vite emitted the existing Phaser chunk-size advisory.
- Local browser — hero-selection screen loaded; VEGA selection preserved unique allied picks; confirmation entered preparation.
- Stage 1 phone play-test — not performed; remains unchecked above.

## Stage 3 — Online play

Status: implemented and locally verified. The automated and two-browser match gates passed; no public deployment or separate physical-device test is claimed.

### Evidence recorded

- Added a Node.js WebSocket server with a fixed 30 Hz simulation, 20 Hz per-room snapshots, health endpoint, validated/versioned messages, 4 KiB payload cap, per-socket and join-attempt rate limits, monotonic per-player input sequences, and bounded 150 ms hit rewind.
- Added six-digit custom rooms, casual queueing with bot fill after 20 seconds, reconnect slots, immediate bot takeover on disconnect, live-player-only AFK takeover, and reconnect slot restoration. Bots remain visibly labeled BOT.
- Added client movement prediction, snapshot reconciliation, remote-player interpolation, reconnect handling, lobby/hero-selection/match UI, and a user-provided ephemeral room display name. No account, Firebase, ranked queue, or online rewards were added.
- Snapshot filtering omits unseen enemy actors, removes the hidden Core carrier ID, and clips enemy line-effect coordinates to the team's visible segment. Tests cover those cases plus malformed/teleport-shaped payloads, replay/gapped/stale inputs, 400 ms delayed input, the 150 ms rewind cap, custom rooms, casual bot fill, reconnect, and AFK takeover.
- Two independent local browser clients created and joined a custom room as Alice and Bob, started the same match, confirmed hero selection, and reached active play with real bots filling the remaining slots. A desktop-browser keyboard input moved the local player marker from x=14.5 to x=18.0. This was a localhost browser test, not a separate-device or public-WAN test.
- Reconnect, AFK, and casual-fill tests shorten their timers for speed; default production intervals remain 20 seconds.
- `npm test -- --run` — passed (4 files, 34 tests).
- `npm run typecheck` — passed for the browser client and server.
- `npm run build` — passed; Vite reports the dynamically loaded Phaser chunk advisory (1,208.43 kB minified, 332.40 kB gzip).
- `npm install --package-lock-only --ignore-scripts` — completed with 0 reported vulnerabilities.

### Stage 3 gate checklist

- [x] Authoritative 30 Hz server simulation, 20 Hz snapshots, prediction/reconciliation, interpolation, and rewind bounded to 150 ms.
- [x] Real two-browser custom-room match; both clients joined the same active match, while open slots were clearly labeled BOT.
- [x] Six-digit rooms, casual queue/bot-fill timeout, reconnect grace, reconnect takeover/slot reclaim, and AFK takeover are implemented and integration-tested.
- [x] Hidden enemy coordinates are filtered from player, Core, and line-effect snapshots; malformed movement/teleport data, replayed/gapped inputs, and stale inputs are rejected.
- [x] Automated suite, TypeScript checks, production build, and local two-browser play check pass. The test suite exercises a 400 ms delayed input and confirms rewind is capped at 150 ms.

### Known limitations

- Online rooms and match state are in-memory on one server instance; restarting it ends active rooms. Public deployment needs HTTPS/WSS via a TLS-terminating proxy.
- The delayed-input test does not simulate packet loss or a public-WAN connection; the browser match used localhost. These are not represented as verified.
- Physical phone testing remains unperformed, as recorded under Stage 1.

## Stage 4 — Accounts, social, and safety

Status: implemented; the required local emulator gate passed. No live Firebase project or provider credentials are configured, so production authentication and deployment remain disabled.

### Evidence recorded

- Added Firebase Anonymous and Google sign-in flows, policy/age confirmation, atomic case-insensitive nickname claims, profile and match-history summaries, friend-code/nickname search and requests, three-person parties, single-use 20-minute hashed invitations, leader casual queue, reason-coded reports, block/mute controls, bilingual privacy/terms, and in-app account deletion.
- Firebase web identifiers in `.env.example` are blank and both provider flags default false. The default browser smoke test showed only the offline match flow; there was no online entry without Firebase configuration.
- Trusted callable Functions own profile/social/deletion writes. Firestore rules deny all client writes, including profile, history, friendship, party, report, results, rewards, and inventory data. The README documents the data model, rate limits (search 20/min, friend request 10/min, party invite 5/min, report 5/min), server trust boundary, deployment steps, and retention/legal limits.
- The WebSocket identity verifier now requires both an accepted policy version and a server-read nickname; account mutations other than initialization, policy acceptance, summary, and deletion also require consent. An emulator integration case verifies these restrictions.
- `npm run test:firebase` — passed on isolated Auth, Firestore, and Functions emulators (`demo-volta-core`): 2 files, 4 tests. Coverage includes profile/friend authorization, prohibited client writes, nickname uniqueness, friend/party/invite flows, server identity, moderation controls, and account deletion verified against Auth and Firestore.
- `npm test -- --run` — passed (38 passed; 4 emulator-only tests skipped when emulators are not started).
- `npm run typecheck`, `npm run build`, and `npm run build:functions` — passed. Vite retains the Phaser chunk advisory (1,208.43 kB minified, 332.40 kB gzip).
- `npm audit --omit=dev` and `npm audit --prefix functions` — 0 vulnerabilities. The root development dependency audit reports 7 moderate advisories in Firebase CLI tooling.

### Stage 4 gate checklist

- [x] Without configured Firebase/auth, account and online entry remain closed; no fake authentication or online identities are provided.
- [x] Profile/friend access controls and denial of client writes to profile, history, results, RP/Coins-related, reward, and inventory data pass Firestore emulator tests.
- [x] Backend account deletion removes the Firebase Auth identity and associated profile/social/history data in the emulator test.
- [x] Account operations and direct game-server identity require accepted policies; the game server obtains the nickname from the trusted profile.

### Known limitations and manual checks

- Guest authentication was exercised against the Auth emulator; Google OAuth has not been tested against a real provider because there is no project configuration. No production Firebase deployment or real credentials were added.
- Firebase CLI 16 requires Node.js 22+ and JDK 25+ for emulator commands. The emulator suite passed with the available Node 26 host; Functions are configured for Node 20, so a Node 20 production-runtime deployment check remains outstanding.
- Age is a self-attestation; nickname moderation is limited to format/reserved-name checks. Mute prevents party invitations only; there is no voice or free-text chat. Reports have no staff moderation console.
- The in-app deletion path is tested, but no public web deletion endpoint, production backup-retention policy, OAuth-domain configuration, or legal review exists yet.
- Physical phone play-testing remains unperformed as recorded under Stage 1.

## Stage 5 — Ranked and progression

Status: implemented; the Stage 5 local emulator gate passed. Firebase production configuration remains disabled and no real player identities or production data were added.

### Evidence recorded

- Added one typed source for rank divisions, RP transitions/demotion, monthly season reset, hidden Elo MMR, level XP, Coins, daily reset, mastery thresholds, and cosmetic catalog. The rules follow `GAME_SPEC.md`: eligible online wins/losses award 100/60 XP, each level requires 300 XP, and level 5 requires 1200 XP.
- Ranked identity requires server-read level 5. Ranked parties are checked against trusted profile levels and tier indices; tier spread is capped at two. Ranked matches start only with six human queue members and never use the casual queue's bot fill. Waiting reports elapsed time and says the estimate is unavailable.
- Ranked outcomes and current-season leaderboard entries are written server-side. The client summary omits MMR. RP uses +25 win, -18 loss, +5 MVP and -30 abandonment; division demotion lands at 75 RP and RP cannot go below zero. Monthly reset halves RP with floor.
- Eligible online matches with at least two human participants award 50 Coins for a win or 30 for a loss. Offline and one-human bot matches earn no XP, Coins, quest progress, or mastery. Three tasks are selected from the seven defined quests each day at midnight in Europe/Istanbul; each pays 100 Coins, and one unclaimed quest can be rerolled per day. Kill, objective, Echo reveal, damage, and healing progress is taken from authoritative simulation counters.
- The shop contains 16 hero skins, four trails, six emotes, and four frames, priced 500–1500 Coins. Purchases are transactional; no real-money purchase path exists. Hero mastery grants 10 points per eligible match and 5 for a win, with badges at 100/300/700.
- A monthly UTC scheduled Function settles the ended season leaderboard and awards one tier-coded cosmetic entitlement per ranked participant. Season-reward documents and ledger entries are written in one transaction, so rerunning settlement is safe.
- An explicit in-match ranked exit applies the RP leave penalty and increments a server-side abandon count. Queue cooldown doubles from 30 seconds and caps at 10 minutes; the server rejects solo and party ranked joins during the cooldown and returns the remaining wait. Socket disconnect/reconnect flow does not set the intentional-abandon flag.
- Match results, quest claims, purchases, and season rewards use transactionally checked idempotency ledgers. Emulator tests replayed match results, quest claims, cosmetic purchases, and season settlement; they verified single rewards, expected wallet balances, XP, mastery, RP/MMR, leaderboard projection, season rewards, and ranked cooldown.
- Shared progression storage now resolves Firebase Admin from the runtime that owns the supplied Firestore instance. The emulator test had exposed that loading the same helper from two separate Admin SDK installations made server-timestamp transforms incompatible; the shared source fixed that boundary.

### Stage 5 gate checklist

- [x] Ranked level-5 lock, two-tier party limit, wait state, six-human-only queue, and no ranked bot fill are enforced.
- [x] Server RP, hidden Elo MMR, rank limits/demotion, monthly reset, and season leaderboard are implemented and covered by tests.
- [x] Casual/custom online rewards require at least two humans; offline and one-human bot matches produce no progression rewards.
- [x] Three daily missions, 100-Coin claims, the 500–1500 Coin cosmetic shop, cosmetic purchase, and hero mastery are server-owned.
- [x] The full seven-task daily quest pool, one-reroll-per-day limit, event counters, scheduled season-cosmetic settlement, and capped ranked-abandonment cooldown are implemented and covered by tests.
- [x] Concurrent/replayed match results, quest claims, purchases, and season rewards do not award value twice; the Firestore emulator validates the transactional behavior.
- [x] `npm run test:firebase` — passed against isolated Auth, Firestore, and Functions emulators (2 files, 6 tests).
- [x] `npm test -- --run` — passed (6 files, 49 passed; 6 emulator-only tests skipped outside emulator mode).
- [x] `npm run typecheck`, `npm run build`, and `npm run build:functions` — passed. Vite retains the existing dynamically loaded Phaser chunk-size advisory.

### Known limitations and manual checks

- No live Firebase project, Google OAuth, production deployment, or real online match has been exercised; provider flags remain off without explicit configuration.
- Emulator tests invoke season settlement directly and verify idempotency; the deployed Cloud Scheduler trigger and production runtime have not been exercised without a Firebase project.
- Production runtime verification and physical phone testing remain outstanding as recorded above.

## Stage 6 — Tutorial, training, Liman, polish, and PWA

Status: implemented in code with automated validation and a local desktop-browser smoke check. The real-device/offline-install and TWA release gate remains open; Stage 7 has not started.

### Evidence recorded

- Added a 90-second tutorial entry, explicit skip and replay paths, and an endless training range. Tutorial progression reads the local `MatchState`: movement distance, fired shot, precision hit, successful skill cooldown, and planted Core. Training mode uses stationary, visibly labeled BOT targets, prevents practice targets from dying, keeps the range active, and does not award online progression.
- Added Liman using the exact 21×31 grid from `GAME_SPEC.md`. `mapId` now follows the offline match state and drives team spawn points, objective sites, pathing, collision, sight checks, ability placement, map rendering, mini-map, and bilingual harbor/market callouts. Existing online matches default to Çarşı.
- Added persisted standard/red-green/blue-yellow team color modes with non-color shape cues, reduced-effects graphics mode, and a sound on/off option. Low graphics lowers scene draw cadence, disables antialiasing and camera shake, and skips tile decoration while preserving gameplay warnings. Added short synthesized shot, precision-hit, skill, Core-plant, and movement cues; there are no copied/licensed samples or synthetic voice claims.
- Added production PWA manifest metadata, standalone landscape display, standard/maskable SVG icons, fullscreen and landscape-lock request, safe-area CSS, and a same-origin service worker. `npm run build` runs `scripts/prepare-pwa.mjs`, which precaches the built root, index, script/style chunks, manifest, and icons under a content-derived cache version. The production preview's service worker controlled the browser page; static verification confirmed all 13 precache URLs exist, with two manifest icons and landscape orientation.
- Local desktop browser smoke check on the production preview: Liman selection persisted as `volta.map=harbor`; the tutorial displayed the 90-second step coach and BOT targets; leaving the lesson returned to the menu with replay available; the training range showed three target BOTs and reset/exit controls. After a rebuild, browser reload verified that the updated service worker replaced the prior cached shell and rendered the current hashed bundle. This was not a phone, tablet, emulator, installed-PWA, or offline-reload test.
- Added `twa/README.md` with the production-origin, package ID, Bubblewrap/PWABuilder, signing fingerprint, `assetlinks.json`, and closed-track testing steps. No package ID, signing key, certificate fingerprint, `assetlinks.json`, or Play Console state is fabricated.

### Stage 6 automated gate checklist

- [x] Tutorial exercise steps are connected to real movement, shot/hit, skill-cast, and Core state; skip/replay and practice modes work.
- [x] Liman grid dimensions, map-specific match state, and training-mode gameplay are covered by focused tests.
- [x] Two-language strings for Stage 6 UI and map callouts live in `src/i18n/stage6.ts`.
- [x] Production build generates the installable manifest and precaches every built offline-shell resource.
- [x] `npm test -- --run` — passed (7 files, 52 passed; 6 emulator-only tests skipped).
- [x] `npm run typecheck` — passed.
- [x] `npm run build` — passed; existing Phaser chunk-size advisory remains (1,208.43 kB minified, 332.40 kB gzip).
- [ ] Physical-device/emulator install, offline reload, fullscreen/landscape, and small-screen review.
- [ ] Target-device 60 FPS profiling. No supported device/emulator profiler result was collected in this session; performance target is unverified.

### Manual release work (not marked complete)

- Test installed PWA and offline reload on physical Android and iOS devices; inspect both locales and small-screen/menu/match layout.
- Measure 60 FPS behavior on a representative target device/emulator; record the device, graphics mode, and profiler evidence.
- For a TWA, choose the actual Android package ID and signing process, generate the project using the production HTTPS origin, publish the matching release-certificate `assetlinks.json`, and perform signed internal/closed-track install and trust verification. Keep private signing material out of this repository.
- Complete Stage 1 phone play-test and the existing Firebase/OAuth/legal/production deployment tasks before a release claim.
