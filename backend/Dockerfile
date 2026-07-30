# ── Stage 1: Builder — compiles mediasoup native worker ──────────────────────
FROM node:22-alpine AS builder

# Build deps required by mediasoup native compilation
RUN apk add --no-cache python3 py3-pip make g++ linux-headers openssl-dev

WORKDIR /app

# Copy package files first for layer caching
COPY package*.json ./

# Install deps and compile mediasoup native worker
# Use npm install --omit=dev for better compatibility with Docker caching
# Add verbose flag to see progress during long builds
RUN npm install --omit=dev --prefer-offline --no-audit --loglevel=verbose

# Copy remaining source
COPY . .

# ── Stage 2: Production image ─────────────────────────────────────────────────
FROM node:22-alpine AS production

# openssl: required by mediasoup DTLS
# ffmpeg: required for server-side recording (audio/video mixing)
RUN apk add --no-cache openssl ffmpeg font-dejavu

WORKDIR /app

# Copy compiled app from builder
COPY --from=builder /app .

# Create directories for uploads, recordings, and chat with proper permissions
# Node.js runs as 'node' user by default in official images
RUN mkdir -p uploads class-recordings chat_data && \
    chmod 755 uploads class-recordings chat_data && \
    chown -R node:node uploads class-recordings chat_data

# Expose app port (UDP/TCP 40000-49999 are published in docker-compose)
EXPOSE 5001

# Switch to non-root user for security
USER node

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD node -e "require('http').get('http://localhost:5001/api/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

# Start application with initial 256MB heap allocation to run without lag
CMD ["node", "--initial-old-space-size=256", "--max-old-space-size=4096", "src/server.js"]
