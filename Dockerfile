# Multi-stage production Dockerfile (Specification Section 24 & BE-D4)
# Pinned Node 20 LTS Debian slim base image (glibc + OpenSSL for Prisma & Argon2),
# non-root runtime user, and zero devDependencies / build tools in runtime stage.

FROM node:20.19.2-bookworm-slim AS builder

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install all dependencies cleanly from lockfile
COPY package.json package-lock.json ./
COPY prisma ./prisma/
RUN PRISMA_SKIP_POSTINSTALL_GENERATE=1 npm ci

# Generate Prisma client (glibc + OpenSSL 3) and compile TypeScript
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src/
RUN npx prisma generate && npm run build

FROM node:20.19.2-bookworm-slim AS prod-deps

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:20.19.2-bookworm-slim AS runtime

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PORT=3001

WORKDIR /app

# Create non-root runtime user (Section 24 & BE-D9)
RUN groupadd -r nodejs && useradd -r -g nodejs -s /usr/sbin/nologin nestjs

COPY --from=prod-deps --chown=nestjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nestjs:nodejs /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=nestjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nestjs:nodejs /app/dist ./dist
COPY --from=builder --chown=nestjs:nodejs /app/prisma ./prisma

USER nestjs

# Document internal container port only — never publish host ports directly in production compose
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/health/live').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/main.js"]
