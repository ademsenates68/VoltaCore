# VoltaCore progress

## Current scope

Only Stage 1 from `GAME_SPEC.md` is authorized in this work. Stage 2 and later remain out of scope.

## Stage 1 — Offline 3v3 bot match

Status: implemented and locally verified; the Stage 1 transition gate remains open for a real phone play-test.

### Evidence recorded

- The starting repository had only `README.md` and no application manifest, source tree, or test suite.
- The full supplied `GAME_SPEC.md` was copied to the repository root; its SHA-256 matches the attachment (`76697B011804D0E5CDD599CC6CA233A08852C7354551A0B2EF351D08BD5C3223`).
- `.github/copilot-instructions.md` was created with 15 lines before gameplay implementation.
- The app is a local React/TypeScript/Phaser game. It contains no account, Firebase, matchmaking, server, or remote asset requirement; all UI and game assets are local.
- The production app defers loading Phaser and the battle scene until the player starts a match, and surfaces a loading error rather than silently failing.
- Live browser verification on the local app showed the hero-selection screen, a running 16:9 match canvas, round timer/score/objective/HUD, and all five bots labeled BOT. The temporary dev server was local-only.
- Automated gameplay coverage includes map dimensions and visibility, wall collision, preparation movement bounds, ordinary/precision damage, plant/defuse/timeout/wipes, Core drop and pickup, ability effects, and bot setup.
- The final `npm test` run passed: 2 test files, 14 tests. `npm run typecheck` passed. `npm run build` passed; Vite reported the separately loaded Phaser chunk at 1,208.43 kB minified (332.40 kB gzip), above its 500 kB advisory threshold. `npm audit --omit=dev` reported 0 vulnerabilities.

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

- `npm test` — passed (2 files, 14 tests).
- `npm run typecheck` — passed.
- `npm run build` — passed; Vite emitted a bundle-size advisory for the dynamically loaded Phaser chunk.
- `npm audit --omit=dev` — 0 vulnerabilities.
- Browser: local app loaded; start button opened a live 16:9 match canvas with 5 BOT roster entries and active HUD. This was a desktop browser check, not a phone play-test.
