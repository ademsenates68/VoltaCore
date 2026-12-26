# VOLTA CORE

Stage 1 is a local, offline 3v3 Core Rush match on the Çarşı map. It needs no account, network service, Firebase project, or environment variables.

## Run locally

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. Build and preview the production client with:

```sh
npm run build
npm run preview
```

## Verify

```sh
npm test
npm run typecheck
```

## Controls

- Desktop: WASD move, mouse aim/fire, R reload, E interact, 1/2 skills, Q ultimate.
- Touch: left movement stick; right-side fire, reload, interaction, skill, and ultimate buttons. Drag in the play area to aim.
- During a round, hold E at a site to plant or beside a planted Core to defuse. A dead player can tap a map point to send their once-per-round Echo.

All five non-player actors are real local bots and are identified as BOT in the roster. There is no matchmaking, online play, account, reward, or server feature in this stage.

## Stage scope

Only Stage 1 from `GAME_SPEC.md` is implemented. The Node/WebSocket server, online features, other maps, and remaining heroes are not part of this stage. Phone play-testing is a manual check and is recorded separately in `PROGRESS.md`.