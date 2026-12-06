# سهرة · Sahra

An Arabic (Syrian dialect), AI-powered party game for gatherings. One shared screen shows the game;
everyone plays from their phone's browser. No installs, no accounts.

> Status: **Phase 0 — project skeleton.** No gameplay yet.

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

Open <http://localhost:5173>. Both `/host` and `/play` show a **"متصل بالسيرفر"** badge with live
latency once the socket connects.

**Testing on real phones:** Vite listens on all interfaces. Find your PC's LAN IP (`ipconfig`), then
on a phone on the same Wi-Fi open `http://<LAN-IP>:5173/play`. If it doesn't load, allow Node
through Windows Firewall for private networks.

### Configuration

The server reads `apps/server/.env` (copy from `.env.example`). All defaults work for local dev, so
the file is optional. Every variable is validated with zod at boot (`src/config/env.ts`), and a bad
value stops the server immediately with a clear message.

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
