FROM node:26.15.1-alpine AS base


# Install OpenSSL for Prisma and git for SRD import
# APK_REFRESH keys the apk layers to the calendar week (CI passes it), so a
# cached "apk add" layer cannot keep shipping packages that have since been
# fixed. Docker keys layers on the command text, not on the Alpine repository.
ARG APK_REFRESH=unset
RUN echo "apk refresh: $APK_REFRESH" && apk upgrade --no-cache && apk add --no-cache openssl git

# Install dependencies only when needed
FROM base AS deps
WORKDIR /app

# Copy root and participating workspace manifests.
COPY package.json package-lock.json ./
COPY apps/codex/services/doc-api/package.json ./apps/codex/services/doc-api/
COPY packages/document-contracts/package.json ./packages/document-contracts/
COPY packages/rules-contracts/package.json ./packages/rules-contracts/

RUN npm ci \
    --workspace=nexus-codex-doc-api \
    --workspace=@nexus/document-contracts \
    --workspace=@nexus/rules-contracts \
    --include-workspace-root

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
# zod is hoisted to the root; packages that could not hoist (for example
# @types/node) install into the workspace's own node_modules, which copying
# only /app/node_modules silently drops.
COPY --from=deps /app/apps/codex/services/doc-api/node_modules ./apps/codex/services/doc-api/node_modules
COPY --from=deps /app/packages/rules-contracts/node_modules ./packages/rules-contracts/node_modules
COPY package.json package-lock.json ./
COPY apps/codex/services/doc-api/package.json ./apps/codex/services/doc-api/
COPY apps/codex/services/doc-api/tsconfig.json ./apps/codex/services/doc-api/
COPY apps/codex/services/doc-api/prisma ./apps/codex/services/doc-api/prisma
COPY apps/codex/services/doc-api/src ./apps/codex/services/doc-api/src
COPY packages/document-contracts ./packages/document-contracts
COPY packages/rules-contracts ./packages/rules-contracts
# Single source of truth for 2024 SRD equipment (copied into dist/data by `npm run build`).
COPY packages/character-creator/src/data/equipment.json ./packages/character-creator/src/data/equipment.json
COPY scripts/build-workspace-dependencies.mjs ./scripts/build-workspace-dependencies.mjs

RUN node scripts/build-workspace-dependencies.mjs --workspace nexus-codex-doc-api && \
    npm run prisma:generate --workspace=nexus-codex-doc-api && \
    npm run build --workspace=nexus-codex-doc-api

# Production image, copy all the files and run
FROM base AS runner
# Keep npm and its bundled dependencies out of the runtime filesystem.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app

ENV NODE_ENV=production

# Create a non-root user
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 fastify

# Copy necessary files
COPY --from=builder /app/node_modules ./node_modules
# zod is hoisted to the root; packages that could not hoist (for example
# @types/node) install into the workspace's own node_modules, which copying
# only /app/node_modules silently drops.
COPY --from=builder /app/apps/codex/services/doc-api/node_modules ./apps/codex/services/doc-api/node_modules
COPY --from=builder /app/packages/rules-contracts/node_modules ./packages/rules-contracts/node_modules
COPY --from=builder /app/apps/codex/services/doc-api/dist ./apps/codex/services/doc-api/dist
COPY --from=builder /app/apps/codex/services/doc-api/prisma ./apps/codex/services/doc-api/prisma
COPY --from=builder /app/apps/codex/services/doc-api/package.json ./apps/codex/services/doc-api/package.json
COPY --from=builder /app/packages/document-contracts ./packages/document-contracts
COPY --from=builder /app/packages/rules-contracts/package.json ./packages/rules-contracts/package.json
COPY --from=builder /app/packages/rules-contracts/dist ./packages/rules-contracts/dist
COPY --from=builder /app/package.json ./package.json

# Change ownership
RUN chown -R fastify:nodejs /app

USER fastify
WORKDIR /app/apps/codex/services/doc-api

EXPOSE 3000

ARG VERSION=dev
ARG COMMIT_SHA=unknown

LABEL org.opencontainers.image.title="Nexus Codex Document API" \
      org.opencontainers.image.source="https://github.com/joelmale/nexusVTT" \
      org.opencontainers.image.version="$VERSION" \
      org.opencontainers.image.revision="$COMMIT_SHA"

# Run database migrations and start the compiled server. `exec` makes node PID 1
# explicitly, so SIGTERM from `docker stop` reaches the server's shutdown handler
# whatever the shell does (Alpine's busybox ash already execs the last command).
CMD ["sh", "-c", "/app/node_modules/.bin/prisma migrate deploy && exec node dist/server.js"]
