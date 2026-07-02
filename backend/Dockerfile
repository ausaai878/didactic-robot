FROM node:20-bullseye-slim

# Install build tools needed for mediasoup native compilation
RUN apt-get update && apt-get install -y \
    python3 \
    python3-pip \
    build-essential \
    gcc \
    g++ \
    make \
    clang \
    pkg-config \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy package files
COPY package.json package-lock.json ./

# Install ALL dependencies including mediasoup (no --no-optional)
RUN npm ci --include=optional

# Copy source code
COPY . .

# Expose port
EXPOSE 3000

# Start server
CMD ["node", "--max-old-space-size=2048", "src/server.js"]
