# syntax=docker/dockerfile:1
# One Dockerfile, two images (pick with --target, docker-compose.prod.yml does):
#   server  the NestJS game server (Socket.IO + API), no web files
#   web     nginx with the built React app; proxies /api and /socket.io to `server`

ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-alpine AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# pnpm at the exact version pinned in package.json → packageManager.
RUN corepack enable
WORKDIR /repo

# ── build everything once ─────────────────────────────────────────────────
FROM base AS build
# Manifests first: the slow install step stays cached until a dependency changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @sahra/shared build \
 && pnpm --filter @sahra/server build \
 && pnpm --filter @sahra/web build
# A self-contained copy of the server: its production dependencies only,
# with @sahra/shared copied in (not symlinked to the workspace).
RUN pnpm --filter @sahra/server deploy --prod /out

# ── the game server ───────────────────────────────────────────────────────
FROM node:${NODE_VERSION}-alpine AS server
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./
COPY --from=build --chown=node:node /out/node_modules ./node_modules
# Straight from the build tree: `deploy` packs files like npm does, and would
# skip dist/ because .gitignore lists it.
COPY --from=build --chown=node:node /repo/apps/server/dist ./dist
# System prompts are read at runtime from ../../prompts relative to dist/ai.
COPY --from=build --chown=node:node /repo/apps/server/prompts ./prompts
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "dist/main.js"]

# ── nginx + the web app ───────────────────────────────────────────────────
FROM nginx:1.29-alpine AS web
RUN rm /etc/nginx/conf.d/default.conf
COPY deploy/nginx/snippets /etc/nginx/snippets
# Two configs, https and http; the start script picks one (see the script).
COPY deploy/nginx/variants /etc/nginx/variants
COPY --chmod=755 deploy/nginx/18-sahra-config.sh /docker-entrypoint.d/
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
