# Stage 1: Build dependencies
FROM node:20-alpine AS builder

WORKDIR /usr/src/app

# Install build essentials for native compile (needed for sqlite3 if prebuilts fail)
RUN apk add --no-cache python3 make g++

COPY package*.json ./

# Install all dependencies (including devDependencies for any compilation)
RUN npm ci

# Stage 2: Runtime
FROM node:20-alpine

WORKDIR /usr/src/app

COPY package*.json ./

# Install only production dependencies
RUN npm ci --only=production

# Copy built node_modules from builder to get compiled sqlite3
COPY --from=builder /usr/src/app/node_modules ./node_modules
COPY . .

# Create the data directory for SQLite database storage and assign permissions to node user
RUN mkdir -p src/data && chown -R node:node /usr/src/app

# Run as non-root user for security hardening
USER node

ENV PORT=3000
ENV NODE_ENV=production

EXPOSE 3000

# Native Node.js healthcheck probe (requires no curl/wget installation in Alpine)
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e " \
  const http = require('http'); \
  const req = http.get('http://localhost:' + (process.env.PORT || 3000) + '/health', (res) => { \
    process.exit(res.statusCode === 200 ? 0 : 1); \
  }); \
  req.on('error', () => process.exit(1)); \
  "

CMD ["node", "src/server.js"]
