# VoltaCore progress

## Current scope

Stages 1 and 2 from `GAME_SPEC.md` are implemented and locally verified. Do not begin Stage 3 before the Stage 2 gate is accepted.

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
