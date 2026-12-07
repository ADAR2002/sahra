# Deploying سهرة · Sahra

One Linux server (VPS), Docker, and a domain name. nginx serves the web app and proxies the game
server, and Let's Encrypt provides HTTPS (phones need HTTPS for the screen wake lock, and browsers
trust it). Budget: the smallest VPS (1 vCPU, 1 GB RAM) is plenty for many rooms at once.

```
phones / TV ──HTTPS──▶ web (nginx: app files, /api, /socket.io) ──▶ server (NestJS) ──▶ redis
                         ▲
                certbot (renews the certificate)
```

| File                         | What it is                                                     |
| ---------------------------- | -------------------------------------------------------------- |
| `Dockerfile`                 | Two images: `server` (the game server) and `web` (nginx + app) |
| `docker-compose.prod.yml`    | redis + server + web + certbot, logs rotated, auto-restart     |
| `docker-compose.local.yml`   | Override to try it all on your machine over plain HTTP         |
| `.env.production.example`    | The settings to copy and fill in                               |
| `deploy/init-letsencrypt.sh` | First start + first certificate, once                          |
| `deploy/nginx/`              | nginx config (HTTP/HTTPS variants, picked at start)            |

## 0. Try it on your machine first (optional)

With Docker Desktop running, from the repo root:

```sh
docker compose -f docker-compose.prod.yml -f docker-compose.local.yml up -d --build
```

Open <http://localhost:8080> (TV) and join from a second tab (phone). No AI and no
`.env.production` needed; add `LLM_PROVIDER=mock` in front of the command to see the AI paths
with a fake model. Stop with `down` (add `-v` to wipe its Redis data).

## 1. The server

- Any VPS with Ubuntu 24.04 (or similar), a public IPv4, ports **80** and **443** open.
- Install Docker Engine with the Compose plugin: <https://docs.docker.com/engine/install/>.
- Point your domain's **DNS A record** at the server's IP, and wait until `ping your.domain`
  answers from that IP. Let's Encrypt checks it.

## 2. Code and settings

```sh
git clone <your repo URL> sahra && cd sahra
cp .env.production.example .env.production
nano .env.production
```

Set `DOMAIN` and `LETSENCRYPT_EMAIL`. Leave `LLM_PROVIDER=off` for a free setup with the
built-in packs. For the AI packs and host, set `LLM_PROVIDER=anthropic` and paste an API key from
the Claude Console into `ANTHROPIC_API_KEY`. That file stays on the server: it is in
`.gitignore`, and `.dockerignore` keeps it out of the images too (it's read when containers start).

## 3. First start + HTTPS

```sh
sh deploy/init-letsencrypt.sh
```

It builds and starts everything (nginx serves plain HTTP at first), asks Let's Encrypt for a
certificate, and restarts nginx with HTTPS. Running it means you accept the Let's Encrypt
subscriber agreement. To rehearse without hitting their rate limits, run it as
`STAGING=1 sh deploy/init-letsencrypt.sh` first (the browser will warn: a test certificate),
then again without `STAGING`. Then open `https://your.domain`.

From now on, the certificate renews itself (the `certbot` container checks twice a day, nginx
reloads every 6 hours), and every container comes back after a reboot.

## Everyday commands

To save typing, set these once per shell (they make plain `docker compose` use the production
files):

```sh
export COMPOSE_FILE=docker-compose.prod.yml COMPOSE_ENV_FILES=.env.production
```

| Task                          | Command                                    |
| ----------------------------- | ------------------------------------------ |
| Update to the latest code     | `git pull && docker compose up -d --build` |
| What's running, is it healthy | `docker compose ps`                        |
| Server logs (JSON, live)      | `docker compose logs -f server`            |
| nginx access log              | `docker compose logs -f web`               |
| Changed `.env.production`     | `docker compose up -d` (recreates server)  |
| Stop everything               | `docker compose down` (data stays)         |

An update restarts the server: games in progress pause for a few seconds and pick up again
(rooms live in Redis, phones reconnect on their own).

## Logs and metrics

Server logs are one JSON object per line (`level`, `context`, `message`, …), kept in Docker's
rotating log files (3 × 10 MB per container). Every AI call has a line with its cost:

```sh
docker compose logs server | grep LlmUsage
```

`/api/metrics` (Prometheus text format) is blocked at nginx, so it's never public. Read it from
the server itself:

```sh
docker compose exec server wget -qO- http://127.0.0.1:3000/api/metrics
```

| Metric                                      | Meaning                                           |
| ------------------------------------------- | ------------------------------------------------- |
| `sahra_sockets_connected`                   | Screens and phones connected right now            |
| `sahra_games_in_progress`                   | Rooms with a game running                         |
| `sahra_games_started_total`                 | Games started since the server started            |
| `sahra_host_lines_total{source}`            | Host lines said: `ai`, or `fallback` (ready-made) |
| `sahra_llm_calls_total` / `_failures_total` | Calls to the model, and how many failed           |
| `sahra_llm_cost_usd_total`                  | Estimated AI spend since the server started       |
| `process_resident_memory_bytes`             | Server memory                                     |

## When something is wrong

- **`docker compose ps` shows `server` unhealthy:** `docker compose logs server`. A bad setting
  stops it at boot with the exact variable that's wrong.
- **The certificate step fails:** the DNS doesn't point here yet, or port 80 is closed
  (provider firewall or `ufw`). Fix it and run the script again.
- **The site loads but the game says it's offline:** check that `/socket.io/` reaches the server:
  `curl -s "https://your.domain/socket.io/?EIO=4&transport=polling"` should print `0{"sid":…`.
- **The build dies on a 1 GB server** (`Killed`, exit 137): building needs more memory than
  running. Add 2 GB of swap (`fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile
&& swapon /swapfile`) and build again.
- **Rate limits:** nginx allows 30 requests/second per IP with a burst of 60, generous because a
  whole family plays from one home IP. Raise it in `deploy/nginx/snippets/http-common.conf`.
