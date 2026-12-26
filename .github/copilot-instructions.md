# VoltaCore project rules

- Read `GAME_SPEC.md` and `PROGRESS.md` before implementing a stage.
- Implement only the currently requested stage; do not expose unfinished features.
- Keep gameplay rules deterministic and authoritative in the local simulation for offline matches.
- Never send or render hidden enemy coordinates outside valid team visibility.
- Keep all gameplay tuning values in one typed balance module.
- Keep visible text in the project's localization resources.
- Offline bots must be real, functional AI and visibly labeled **BOT**.
- Do not fabricate online players, matchmaking, rewards, authentication, or Firebase behavior.
- Never add real credentials, signing keys, or secrets to source control.
- Preserve existing project data and unrelated working-tree changes.
- Add focused tests for gameplay rules, map validation, visibility, and match flow.
- Run relevant tests and a production build; record actual evidence in `PROGRESS.md`.
- Commit each completed Stage 1 sub-part separately; do not start Stage 2 before its gate.
