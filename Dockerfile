# Multi-stage build for arr-mcp.
# Build context: project root.

# ---- Stage 1: Builder --------------------------------------------------------
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS builder

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci --ignore-scripts

COPY . .

RUN npm run build:ui && npm run build

# ---- Stage 2: Production -----------------------------------------------------
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS production

RUN addgroup -g 1001 -S nodejs && adduser -S nodejs -u 1001

WORKDIR /app

COPY package.json package-lock.json ./

ENV HUSKY=0
RUN npm ci --omit=dev --ignore-scripts

COPY --from=builder /app/dist ./dist

# The connected apps are kept here. A new volume gets the owner of this folder.
RUN mkdir -m 700 /data && chown nodejs /data
ENV DATA_DIR=/data

USER nodejs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
    CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "dist/index.js"]
