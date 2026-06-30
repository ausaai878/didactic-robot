# Meeting Recorder — FFmpeg x11grab mode for smooth screen/video recording
FROM node:22-slim

# Install all required packages:
#   - chromium: headless browser for joining meeting
#   - ffmpeg: screen capture + encoding (x11grab VP9/Opus)
#   - xvfb: virtual framebuffer for headed chromium (eliminates frozen frames)
#   - pulseaudio + alsa-utils: virtual audio for capturing meeting audio
#   - dbus: required by pulseaudio
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    ffmpeg \
    xvfb \
    x11-utils \
    pulseaudio \
    pulseaudio-utils \
    alsa-utils \
    dbus \
    dbus-x11 \
    libpulse-dev \
    && rm -rf /var/lib/apt/lists/*

ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium \
    NODE_ENV=production \
    DISPLAY=:99 \
    PULSE_SERVER=unix:/run/pulse/native

WORKDIR /app

# Copy package files
COPY package.json ./

# Install dependencies
RUN npm install --omit=dev && npm cache clean --force

# Copy recorder service code and startup script
COPY recorder-service.js ./
COPY start.sh ./
RUN chmod +x /app/start.sh

# Create recordings directory
RUN mkdir -p /recordings && chmod 777 /recordings

EXPOSE 3100

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3100/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

CMD ["/app/start.sh"]
