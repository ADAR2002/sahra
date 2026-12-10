# سهرة · Sahra

An Arabic (Syrian dialect), AI-powered party game for gatherings. One shared screen shows the game;
everyone plays from their phone's browser. No TV? «سهرة بلا تلفزيون» puts everything on the phones
(see [below](#سهرة-بلا-تلفزيون-no-tv-just-phones)). No installs, no accounts.

> Status: **Phase 9: free without AI.** Built-in content per theme, no repeats, players pick the
> category of each «مين الكذّاب؟» question, bets on its last question, and «مين الكذّاب؟ عن الشلّة» where the players write the
> questions about themselves (see
> [Playing for free](#playing-for-free-the-built-in-content)). The lobby offers three games: the
> party game below, the trivia bluff game on its own (see
> [«مين الكذّاب؟» mode](#مين-الكذّاب-mode)), or a social-deduction game with secret roles (see
> [«مافيا الحارة»](#مافيا-الحارة-the-second-mode)). The party game: 3 rounds (a pair round ×1,
> a trivia bluff round ×2, then a final where everyone answers ×3), voting, reveals, scores, a
> winner, and "play again". The host picks a theme in the lobby; Claude writes and reviews themed
> prompt packs and fact-checked trivia ahead of time, and the built-in Syrian packs are the
> fallback. Between rounds and at the end, an AI host comments on the game, word by word, on the TV.
> The TV plays sounds and animates the scores; phones stay awake and buzz when it's their turn.
> Ships as two Docker images behind nginx with HTTPS: see [DEPLOY.md](DEPLOY.md).

## How a game goes

```
LOBBY → ROUND_INTRO → ANSWERING → (VOTING → MATCHUP_REVEAL) × prompts → ROUND_RESULTS
      → next round … → GAME_OVER → (play again) LOBBY
```

- **Pair round (1):** with N players there are N prompts; each prompt goes to two players, and
  everyone else votes on it. **Final (3):** everyone answers the same prompt, everyone votes (not
  for themselves).
- **Points** (× the round's multiplier): 100 per vote, +100 for the most votes (no bonus on a
  tie), +250 more if you took every vote (at least 2). If only one of the pair answered, that
  answer wins by forfeit (the win bonus only) and voting is skipped.
- **«مين الكذّاب؟» (2):** two trivia questions with a blank. Everyone writes a believable _lie_ for
  both (typing the real answer, in any spelling, is bounced back). Then, per question, everyone
  picks the truth among the lies, the real answer and one lie written by the game. Finding the
  truth pays 200, and each lie pays its writer 100 per player it fooled (× 2). The game's lie
  pays nobody. Identical lies are merged and share the points.
- A phase ends when its timer runs out, or early once every **connected** player is done. An
  offline player never holds up the room.

## Repo layout

```
apps/
  server/     NestJS 12 + Socket.IO gateway + Redis (ioredis)   → http://localhost:3000
  web/        React 19 + Vite 8 + Tailwind 4, RTL                → http://localhost:5173
packages/
  shared/     Socket event contracts, zod schemas, shared types (built with tsup)
deploy/       nginx config and the first-certificate script (see DEPLOY.md)
docker-compose.yml          Redis 7 on host port 6390 (development)
docker-compose.prod.yml     Production: redis + server + nginx + certbot
Dockerfile                  Two images: `server` and `web` (nginx + the built app)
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

## Playing for free: the built-in content

The game needs no AI and no money: `LLM_PROVIDER=off` is the default everywhere. Then it plays
the content written into the code:

- **«سهرة الضحك»:** one built-in pack per lobby theme (`src/content/prompts.ar.ts` and
  `prompts.themes.ar.ts`), 25 to 65 prompts each, so the theme picked in the lobby counts.
  "Random" picks a theme the room hasn't played yet.
- **«مين الكذّاب؟»:** 95 trivia questions in five categories (`trivia.ar.ts`, plus
  `trivia.more.ar.ts`: 65 written in Phase 9 that still need a human fact-check).
- **No repeats:** a room remembers every prompt and question it played (`askedContent`, keyed
  `packId/itemId`) and deals the unplayed ones first, in both games.
- The AI host «الحكواتي» says ready-made lines.

## AI prompt packs

```
gen:packs / background top-up → writer (Claude) → clean → blocklist + reviewer (Claude) → Redis
game start → read a ready pack this room hasn't played (instant) → else the built-in pack
```

- **Players never wait for a model.** Packs are written ahead of time: by `pnpm gen:packs`, when
  the host picks a theme in the lobby, or in the background when a theme runs low. Starting a
  game only reads Redis. If no AI pack is ready, or anything fails, the built-in pack for the theme is used.
- **Providers** (`LLM_PROVIDER`): `off` (default, built-in packs only, free), `mock` (a deterministic
  fake: offline, free, used by tests), `anthropic` (Claude, `LLM_MODEL`, default
  `claude-opus-5-5`). The rest of the server only sees the `LlmProvider` interface.
- **Credentials** for `anthropic`: run `ant auth login` once (browser sign-in, no key to manage),
  or set `ANTHROPIC_API_KEY`. Never put a key in a committed file.
- **System prompts** live in `apps/server/prompts/<name>.v<N>.md`. A wording change is a new file
  (bump `ACTIVE_PROMPTS` in `src/ai/prompt-registry.ts`). The version is part of the Redis key
  (`packs:pack-generator.v1:kitchen`), so old and new packs never mix.
- **Every call** gets a hard timeout, strict zod validation, and one retry (bad reply or timeout;
  refusals and API errors are not retried). The API also enforces the JSON shape while generating
  (structured outputs).
- **Moderation:** generated packs pass a local blocklist and a second Claude review; a pack is
  dropped if the review can't run (fail closed), and rewritten once if fewer than 17 prompts
  survive. Player answers only go through the instant blocklist (`src/moderation/blocklist.ts`).
  A blocked answer is bounced back to the phone ("جرّب جواب ألطف") so the player can rephrase.
- **Cost:** every call is logged with tokens and dollars, and totals are kept in Redis per scope:
  `HGETALL sahra:usage:all` or `sahra:usage:packs:kitchen`.

```powershell
pnpm --filter @sahra/server gen:packs                    # fill every theme up to PACKS_PER_THEME
pnpm --filter @sahra/server gen:packs -- --theme kitchen
pnpm --filter @sahra/server test:live                    # one real pack from Claude (costs money)
```

### Trivia for «مين الكذّاب؟»

Same path, with a fact-checker instead of a tone reviewer: Claude writes questions (an answer, its
other spellings, and 3 wrong-but-believable fakes), then a second call checks each one: the fact is
true, the answer is the only one that fits, every fake is wrong, and it suits the family. Anything
in doubt is dropped. `gen:trivia` also writes the new questions to
`apps/server/review/trivia-*.md` (gitignored) so a person can read them before a real party. The
checker lowers the risk of a wrong fact but cannot remove it.

```powershell
pnpm --filter @sahra/server gen:trivia                   # fill the trivia shelf up to PACKS_PER_THEME
```

## The AI host «الحكواتي»

```
last reveal of a round → reducer emits COMMENTARY(facts) → gateway → CommentaryService
  → Claude streams (Haiku) → whole words, word filter → commentary:line → host screen
```

- **When:** after each round and once at the end (4 lines a game). The round's line is requested
  as its **last reveal starts**: every point is known by then, so the model gets the reveal's
  seconds as a head start and the results screen usually shows a finished line.
- **The reducer decides, the shell speaks.** `src/game/commentary.ts` is pure: it compares the room
  before and after each event and emits a `COMMENTARY` effect exactly once per moment, with only
  public facts (names, scores, revealed answers). The gateway runs it next to the game: phase
  timers never wait for the model.
- **Streaming:** `LlmService.stream()` has two clocks (3s to the first word, 8s for the whole line)
  and no retry. Each update re-sends the whole line so far (`commentary:line`), so a missed message
  never breaks it. Only whole words are sent, and each one passes the word filter first; if the
  filter trips, the model is stopped and a ready-made line replaces it.
- **Limits:** at most 160 characters (cut at a sentence end), a small `max_tokens`, and at most 12
  model calls per room per 10 minutes. The tone guide lives in `prompts/host.v1.md`; player names
  and answers are passed as data inside `<game_data>` so they can't steer the host.
- **Always speaks:** with `LLM_PROVIDER=off`, or when the model is slow or fails, the host says a
  ready-made line (`src/commentary/fallback-lines.ts`).
- **Model:** `LLM_HOST_MODEL` (default `claude-haiku-5-5`, fast and cheap, thinking off). Costs are
  logged per room: `HGETALL sahra:usage:host:<CODE>`.

## «مين الكذّاب؟» mode

The bluff round from the party game, played for a whole evening. Same engine, same screens, same
rules and points (see above); only the list of rounds changes (`roundsFor(mode)` in
`src/game/rules.ts`): 3+ players, then

| Round             | Questions | Points |
| ----------------- | --------- | ------ |
| 1                 | 3         | ×1     |
| 2                 | 3         | ×2     |
| 3 «السؤال الأخير» | 1         | ×3     |

- **Time to write** grows with the questions: 15s plus 15s per question (`liarAnsweringBaseMs`,
  `liarAnsweringPerQuestionMs`).
- **No repeats on "play again".** The room remembers which questions it has asked
  (`askedContent`, see above). A new game deals the unasked questions first, so the 95 built-in
  questions last thirteen games before one comes back.
- No prompt pack is played, so the theme picker is hidden and the screen names the trivia pack.
  In its place the lobby asks «منين الأسئلة؟»: 📚 built-in questions or 👥 «عن الشلّة».

### Betting on the last question

The ×3 question that ends a «مين الكذّاب؟» game takes bets (built-in questions and «عن الشلّة»,
not the party game's trivia round). On the voting screen each phone picks «بلا رهان» (the default),
💰 300, 🔥 600 or 💣 1000 (`LIAR_BETS` in `@sahra/shared`), then taps the answer it believes.

- **Found the truth:** the usual 200×3, plus the bet. **Fooled:** the bet is lost.
- **No more than you have:** bigger bets are greyed out on the phone and refused by the server, so
  nobody's score goes below zero.
- **Secret until the reveal** (`MatchupState.bets`), so nobody copies the confident ones; then the
  host screen shows who won and lost (`settleBets` in `scoring.ts`), with the truth card.
- 5s more to vote (`betVotingExtraMs`) and 4s more to take in the reveal (`betRevealExtraMs`).

### Picking the category

```
ROUND_INTRO → CATEGORY_PICK → ANSWERING → …
```

With the built-in questions, every round starts with players choosing what its questions are
about: 🦁 حيوانات, 🍽️ أكل ونباتات, 🔬 علوم وفضاء, 🌍 العالم or 🫀 جسم الإنسان
(`TRIVIA_CATEGORIES` in `@sahra/shared`, a `category` on every built-in card).

- **One picker per question,** taking turns round the room over the whole game (`pickerIndex`),
  online players first, nobody twice in a round while others haven't had a go.
- **Three options each,** dealt by the server from categories that still have unasked questions;
  a pick that wasn't on offer is refused.
- **12 seconds** (`categoryPickMs`), over as soon as every picker has chosen. Whoever didn't
  choose in time (or dropped) gets one of their options at random.
- The question is the next unasked one of that category (swapped forward in the deck), and its
  category shows above it on the phones and the host screen.
- **Skipped** with AI-written packs (no categories), «عن الشلّة», and the party game.

### «عن الشلّة»: the players write the questions

```
LOBBY → FACT_WRITING → ROUND_INTRO → ANSWERING → (VOTING → MATCHUP_REVEAL)×N → … → GAME_OVER
```

- **Writing (2 minutes, `factWritingMs`):** each phone writes a strange-but-true fact about
  themselves, taps the word to hide (or types it), and writes one lie for it. A live preview shows
  the question as the others will see it, made by `blankFact()` from `@sahra/shared`, the same
  function the server checks with. All three parts go through the word filter.
- **One question per fact, shuffled.** The last one is worth ×3 alone, the rest are split over a ×1
  and a ×2 round (`groupRounds(n)` in `rules.ts`): 3 facts play 1/1/1, 8 play 4/3/1.
- **The owner sits their own question out:** they write no lie for it and don't vote on it. Their
  lie replaces the built-in fake, as a card of theirs: they earn 100×round for every player it
  fools. The screens say whose fact it is («معلومة عن …»), but not before it's played.
- **Missing facts:** whoever didn't write one in time just has no question about them. If nobody
  wrote any, the game plays the built-in questions instead. The players' facts are one-offs, so the
  no-repeats memory doesn't keep them.

## «سهرة بلا تلفزيون»: no TV, just phones

The home page's «📱 سهرة بلا تلفزيون» (`/play?new=1`) opens a room from a phone: `room:create-phones`
creates a room with no host screen (`screen: 'PHONES'`, `hostSocketId` null, and nobody gets the
host token) and seats that phone as its first player, so it's the VIP 👑.

- **Lobby on the phone:** a big room code, «ابعت للشلّة» (the system share sheet, or the link copied),
  and a QR for whoever's sitting next to you. The VIP picks the game, theme and question source,
  starts, and can kick (in a room with a screen, only the host can).
- **No Mafia:** it needs a screen for the narrator and the discussion, so it isn't offered and the
  server refuses it.
- **Every phone shows what the TV would** (`PhoneStage.tsx`): the answers and who has voted while
  others vote, the reveal (same order and pace as the TV: whose lie, who fell for it, the truth, the
  bets), the full standings with the round's points, the commentator's line, and the winner.
- The engine needed nothing new: rooms already played on with the host screen offline, and the VIP
  already ran the lobby. A room opened from `/host` is unchanged.

## Characters 🎭

Every player is one of 12 characters of our own (`CHARACTERS` in `packages/shared/src/characters.ts`): an emoji, a
Syrian nickname (🦉 البومة الفهمانة, 🌶️ الفليفلة الحرّة, 🫖 الإبريق الحامي…) and its own avatar colour.

- Joining gives you a free one. The browser remembers your last pick (`localStorage`) and asks for it again
  next time (`character` on `room:join` / `room:create-phones`); if someone already has it, you get the first
  free one.
- In the lobby, «غيّر شخصيتك 🎭» opens the grid: taken characters are greyed out with their owner's name.
  `player:character` switches, the server refuses a taken one (`CHARACTER_TAKEN`), and once the game starts
  characters are locked.
- Ids are indexes: add new characters at the end, never reorder them (rooms in Redis keep the index).

## «مافيا الحارة» (the second mode)

The host or VIP picks the mode in the lobby. 5–8 players; no points, one side wins.

```
LOBBY → MAFIA_ROLES → (MAFIA_NIGHT → MAFIA_DAWN → MAFIA_DISCUSSION → MAFIA_VOTE → MAFIA_VERDICT) × n
      → GAME_OVER → (play again) LOBBY
```

- **Roles:** 1 mafia (2 with 7–8 players), 1 doctor, 1 detective, the rest are villagers. Each
  phone shows its role only while the card is held down, then hides it again.
- **Night:** the mafia pick a victim and must agree (they see each other's picks and can change
  theirs; no agreement means no kill). The doctor protects one player, themselves included, but not
  the same player two nights running. The detective asks about one player and only they see the
  answer. Villagers tap a "guess" so every phone looks busy. The night ends early once everyone
  alive has acted.
- **Day:** dawn tells who died (and their role) or that the doctor saved them. Then 2 minutes of
  talking (the host or VIP can cut it short) and an open vote, with "nobody" as an option. The most
  votes is out and their role is shown; a tie means nobody leaves.
- **Win:** the town wins once no mafia is left; the mafia win once they are at least as many as
  everyone else. The dead watch as ghosts. All roles are shown at the end.
- **Secrets stay secret.** The engine is a pure function (`src/game/mafia.ts`, seeded random
  deal). The room view (`mafia.view.ts`) is a whitelist: a living player's role is never in it.
  Each phone's private part (its role, partners, night choices, detective results) goes only to
  that player in `me:state`. A test sweeps many seeds to check nothing leaks.
- **Narrator:** «الحكواتي» speaks at each dawn, each verdict and the end, with
  `prompts/mafia-narrator.v1.md` and public facts only (it is never told a living player's role).
  Ready-made lines cover `LLM_PROVIDER=off` and failures.

## Polish: sounds, motion, phones

- **Sounds** are made in the browser (Web Audio oscillators, no audio files): a pop when a player
  joins, a jingle at each round, a tick in the last 5 seconds, a whoosh per reveal, a ding when the
  truth uncovers, a fanfare at the end. `soundCues(prev, next)` in
  `apps/web/src/components/game/host-sounds.ts` is a pure function of two room snapshots, so each
  cue plays once. Browsers block audio until a click: the first click anywhere unlocks it, and
  the 🔊 button mutes (remembered in `localStorage`).
- **Reading aloud 🗣️:** the TV reads each question as its vote opens («معلومة عن …» first for a
  player's fact), with the browser's own voice (Web Speech API: free, no files, no server), and
  stops when the vote ends. It picks a Syrian voice (`ar-SY`, e.g. Edge's natural ones), else any
  Arabic voice; with no Arabic voice the 🗣️ button doesn't appear at all. It obeys 🔊 and has its
  own switch (remembered). `speechAction(prev, next)` in
  `apps/web/src/components/game/host-speech.ts` decides, purely, like `soundCues`. Phones never
  read: in a phones-only room they would all talk at once.
- **Motion:** results open in the order before the round, then rows slide to the new order (FLIP,
  `useFlip` in `src/lib/motion.ts`) while scores count up; confetti at game over. Everything
  respects the OS "reduce motion" setting.
- **Phones:** the screen stays on during a game (Wake Lock API, HTTPS only), a short buzz when
  it's your turn, Enter sends an answer, and the answer box scrolls above the keyboard.

## Logs and metrics

- In production (`NODE_ENV=production`) the server logs one JSON object per line.
- `GET /api/metrics` returns Prometheus text: connected sockets, games running and started, host
  lines (AI vs ready-made), model calls, failures and spend, memory. nginx blocks it from the
  internet; read it on the server (see DEPLOY.md).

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
