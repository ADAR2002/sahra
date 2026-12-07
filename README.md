# سهرة · Sahra

An Arabic (Syrian dialect), AI-powered party game for gatherings. One shared screen shows the game;
everyone plays from their phone's browser. No installs, no accounts.

> Status: **Phase 2: round "كمّل المثل".** A full game: 3 rounds (two pair rounds ×1/×2, then a
> final where everyone answers ×3), voting, reveals, scores, a winner, and "play again". Prompts are
> a static Syrian pack for now; the AI writes them from Phase 3.

## How a game goes

```
LOBBY → ROUND_INTRO → ANSWERING → (VOTING → MATCHUP_REVEAL) × prompts → ROUND_RESULTS
      → next round … → GAME_OVER → (play again) LOBBY
```

- **Pair rounds (1–2):** with N players there are N prompts; each prompt goes to two players, and
  everyone else votes on it. **Final (3):** everyone answers the same prompt, everyone votes (not
  for themselves).
- **Points** (× the round's multiplier): 100 per vote, +100 for the most votes (no bonus on a
  tie), +250 more if you took every vote (at least 2). If only one of the pair answered, that
  answer wins by forfeit (the win bonus only) and voting is skipped.
- A phase ends when its timer runs out, or early once every **connected** player is done. An
  offline player never holds up the room.

## Repo layout

```
apps/
  server/     NestJS 12 + Socket.IO gateway + Redis (ioredis)   → http://localhost:3000
  web/        React 19 + Vite 8 + Tailwind 4, RTL                → http://localhost:5173
packages/
  shared/     Socket event contracts, zod schemas, shared types (built with tsup)
docker-compose.yml   Redis 7 on host port 6390
```

Everything is ESM (`"type": "module"`). In server code, relative imports end in `.js`
(`import { x } from './x.js'`). That's how Node ESM resolves files, even though the source is `.ts`.

## Prerequisites

- Node 24 (see `.nvmrc`)
- pnpm via Corepack. The exact version is pinned in `package.json → packageManager`.
  If `pnpm` isn't on your PATH and `corepack enable` fails with EPERM (it wants to write into
  `C:\Program Files\nodejs`), install the shim into your user folder instead:
  ```powershell
  corepack enable --install-directory "$env:APPDATA\npm" pnpm
  ```
- Docker Desktop (for Redis)

## Getting started

```powershell
docker compose up -d          # Redis on localhost:6390
pnpm install
pnpm dev                      # builds shared, then runs shared (watch) + server + web in parallel
```

Open <http://localhost:5173/host> for the shared screen, and `/play` in other tabs for players.

**Faster games while testing:** set `GAME_TIME_SCALE=0.3` in `apps/server/.env` (all timers ×0.3).

**Testing with several players in one browser:** each tab is its own player. The seat is kept in
the tab's sessionStorage, so tabs don't steal each other's seat. Refreshing a tab puts it back in
the same seat.

**Testing on real phones:** Vite listens on all interfaces. Find your PC's LAN IP (`ipconfig`) and
open the host screen at `http://<LAN-IP>:5173/host`, so the QR code points somewhere phones can
reach (or set `VITE_PUBLIC_URL` in `apps/web/.env.local`). If phones can't load it, allow Node
through Windows Firewall for private networks.

### Configuration

The server reads `apps/server/.env` (copy from `.env.example`). All defaults work for local dev, so
the file is optional. Every variable is validated with zod at boot (`src/config/env.ts`), and a bad
value stops the server immediately with a clear message. The port variable is `SERVER_PORT`, not
`PORT`: tools often set `PORT` for the web app, and the server must not grab it.

## Server architecture

```
socket intent → zod validation → per-room queue → load (Redis) → reduce → save → broadcast room:state
```

- `src/game/`: the rules as a **pure state machine**: `reduce(state, event, { now }) → new state`.
  No I/O, clock or randomness (ESLint enforces this). Unit-tested without sockets or Redis.
  Randomness (who gets which prompt, answer order) comes from a seeded generator whose seed
  arrives with `GAME_STARTED` and whose state is saved in the room, so a game is replayable.
- `src/rooms/`: the shell around it: Redis store (one JSON blob per room, TTL refreshed on every
  write), per-room serial queue (no lost writes when players act at the same moment), service.
- `src/gateway/`: Socket.IO intents → domain events. Identity comes from `socket.data.session`,
  set by the server, never from the payload. Runs the reducer's effects (e.g. "end that socket").
- Seats are protected by a random token. Only its SHA-256 hash is stored.
- **Timers:** the room stores its phase `deadline`; an in-memory timer per room just _wakes the
  server up_ to dispatch `DEADLINE_REACHED` (ignored if the deadline is stale). Deadlines are also
  indexed in a Redis sorted set, so after a restart every pending timer is re-armed.
- **Privacy:** `room:state` goes to everyone and never says who wrote an answer before the
  reveal. Each player's prompts and ballot come in `me:state`, sent only to their socket.
- Rooms carry a `schema` number. A room saved by an older, incompatible server counts as expired.

## Scripts (run from the repo root)

| Command          | What it does                                                   |
| ---------------- | -------------------------------------------------------------- |
| `pnpm dev`       | Run everything in watch mode                                   |
| `pnpm build`     | Production build of all packages                               |
| `pnpm test`      | All tests. Server integration tests need Redis running         |
| `pnpm lint`      | ESLint with type-aware rules                                   |
| `pnpm typecheck` | `tsc --noEmit` in every package                                |
| `pnpm format`    | Prettier write                                                 |
| `pnpm check`     | format check + lint + typecheck + test (run before committing) |

Run one package's script with `pnpm --filter @sahra/server test` (or `@sahra/web`, `@sahra/shared`).

## How the pieces talk

- **Same origin everywhere.** The browser only talks to the web origin. In dev, Vite proxies
  `/api/*` and `/socket.io/*` to the Nest server. In production, nginx does the same job. So there's
  no CORS, and phones never need the server's port.
- **Typed socket contract.** `packages/shared/src/events.ts` defines `ClientToServerEvents` and
  `ServerToClientEvents`, and both Socket.IO server and client are generic over them.
- **Intents with acks.** Clients send _intents_ (`socket.emit(event, payload, ack)`), and the
  server validates the payload with zod and answers through the ack with `Ack<T>` =
  `{ ok: true, data } | { ok: false, error }`. Use `sendIntent()` from `@sahra/shared` to send one;
  it fixes socket.io-client's `timeout().emitWithAck()` typing, which otherwise returns `any`.

## Version notes

- **TypeScript is pinned to `~6.0`** even though TS 7 is out: typescript-eslint (type-aware linting)
  supports `<6.1` for now. Revisit when it adds TS 7 support.
- pnpm 12 blocks dependency install scripts by default. The allowed ones (`esbuild`, `@swc/core`)
  are listed under `allowBuilds` in `pnpm-workspace.yaml`.
