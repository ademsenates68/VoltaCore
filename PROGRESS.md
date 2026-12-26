# VoltaCore progress

## Current scope

Only Stage 1 from `GAME_SPEC.md` is authorized in this work. Stage 2 and later remain out of scope.

## Stage 1 — Offline 3v3 bot match

Status: in progress; the Stage 1 transition gate has not been met.

### Evidence recorded

- The starting repository had only `README.md` and no application manifest, source tree, or test suite.
- The full supplied `GAME_SPEC.md` was copied to the repository root; its SHA-256 matches the attachment (`76697B011804D0E5CDD599CC6CA233A08852C7354551A0B2EF351D08BD5C3223`).
- `.github/copilot-instructions.md` was created with 15 lines.
- No gameplay implementation, test, or build has been completed yet.

### Gate checklist

- [ ] Application starts independently and an offline 3v3 match starts and ends.
- [ ] Movement, aiming, firing, reload, damage, precision hits, map collision, team visibility and the Çarşı map work.
- [ ] Core pickup/drop, plant, defuse, timeout, simultaneous wipe, Echo, and KOR/SIS/KILIT selections are implemented and tested.
- [ ] BOT labels, objective indicator, timer, score, HUD, results, and restart work; no fake online options are shown.
- [ ] Map layout dimensions and gameplay rules have focused automated tests.
- [ ] Offline play works without network access; tests and production build pass.
- [ ] Player-facing Stage 1 gameplay has been tried on a phone.

### Known limitations

- A phone play-test requires a person/device and has not been performed.
- Firebase, online features, and credentials are intentionally excluded from Stage 1.

## Commands and results

Not available yet; record exact commands and observed results after implementation.
