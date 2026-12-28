# VOLTA CORE

VoltaCore is a tactical 3v3 Core Rush game. Offline matches use the deterministic local simulation and real bots. Stage 3 adds custom rooms and casual online matches hosted by a Node.js WebSocket server; only connected human players enter those modes, and any bot-filled slots are labeled **BOT**. There is no account, Firebase, ranked queue, or online reward system.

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

## Build and verify

```sh
npm test
npm run typecheck
npm run build
npm run preview
```

## Controls

- Desktop: WASD move, mouse aim/fire, R reload, E interact, 1/2 skills, Q ultimate.
- Touch: left movement stick; right-side fire, reload, interaction, skill, and ultimate buttons. Drag in the play area to aim.
- During a round, hold E at a site to plant or beside a planted Core to defuse. A dead player can tap a map point to send their once-per-round Echo.

## Stage scope

Stages 1–3 are implemented: offline bots, all eight heroes, and local-network online play. See `PROGRESS.md` for gate evidence and manual checks. Other maps, accounts, ranking, rewards, tutorial, PWA, and release deployment are not exposed.
