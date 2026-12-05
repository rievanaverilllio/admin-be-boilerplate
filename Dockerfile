# Multi-stage production Dockerfile (Specification Section 24 & BE-D4)
# Pinned Node LTS base image, non-root runtime user, no build tools in runtime stage.

FROM node:20.19.2-alpine AS builder

RUN apk add --no-cache openssl libc6-compat

WORKDIR /app

# Install all dependencies cleanly from lockfile
COPY package.json package-lock.json ./
COPY prisma ./prisma/
RUN PRISMA_SKIP_POSTINSTALL_GENERATE=1 npm ci

# Generate Prisma client (musl + OpenSSL) and compile TypeScript
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src/
RUN npx prisma generate && npm run build

FROM node:20.19.2-alpine AS prod-deps

RUN apk add --no-cache openssl libc6-compat

WORKDIR /app

COPY package.json package-lock.json ./
RUN PRISMA_SKIP_POSTINSTALL_GENERATE=1 npm ci --omit=dev

FROM node:20.19.2-alpine AS runtime

RUN apk add --no-cache openssl

ENV NODE_ENV=production
ENV PORT=3001

WORKDIR /app

# Create non-root runtime user (Section 24 & BE-D9)
RUN addgroup -S nodejs && adduser -S nestjs -G nodejs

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
