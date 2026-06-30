#!/bin/bash
# Recorder startup script
# Sets up virtual display (Xvfb) and PulseAudio virtual sink before starting the recorder service

set -e

echo "========================================="
echo " Meeting Recorder — Startup"
echo "========================================="

# ── 1. Create PulseAudio config for container use ────────────────
mkdir -p /root/.config/pulse
cat > /root/.config/pulse/daemon.conf << 'EOF'
daemonize = yes
fail = no
allow-module-loading = yes
allow-exit = no
use-pid-file = yes
system-instance = no
local-server-type = user
exit-idle-time = -1
flat-volumes = yes
EOF

# Make sure /run/pulse directory exists and is writable
mkdir -p /run/pulse && chmod 777 /run/pulse

cat > /root/.config/pulse/default.pa << 'EOF'
# Load null sink (virtual audio device — FFmpeg captures from this)
load-module module-null-sink sink_name=virtual_out sink_properties=device.description="VirtualOutput"
load-module module-null-source source_name=virtual_in source_properties=device.description="VirtualInput"
# Make virtual_out the default sink so Chromium plays audio into it
set-default-sink virtual_out
set-default-source virtual_out.monitor
# Native protocol for pactl/clients with custom socket path and open access
load-module module-native-protocol-unix socket=/run/pulse/native auth-anonymous=1
EOF

# ── 2. Start PulseAudio ───────────────────────────────────────────
echo "[START] Starting PulseAudio..."
# Unset PULSE_SERVER temporarily so PulseAudio starts local daemon instead of trying to connect to a remote server
PULSE_SERVER= pulseaudio --start --log-target=syslog --exit-idle-time=-1 2>/dev/null || true

# Wait for PulseAudio to be ready
for i in $(seq 1 10); do
  if pactl info &>/dev/null; then
    echo "[START] ✅ PulseAudio ready (attempt $i)"
    break
  fi
  sleep 0.5
done

# Show PulseAudio status
pactl info 2>/dev/null | grep -E "Server|Default" || echo "[START] ⚠️  PulseAudio not responding (audio may use anullsrc fallback)"

# ── 3. Start Xvfb virtual display ────────────────────────────────
echo "[START] Starting Xvfb on :99..."
Xvfb :99 -screen 0 1920x1080x24 -ac +extension RANDR -nolisten tcp &
XVFB_PID=$!
echo "[START] Xvfb PID: $XVFB_PID"

# Wait for Xvfb to be ready
sleep 2

# Verify display is working
if DISPLAY=:99 xdpyinfo &>/dev/null 2>&1; then
  echo "[START] ✅ Xvfb display :99 ready"
else
  echo "[START] ⚠️  Xvfb may not be fully ready, continuing anyway..."
fi

export DISPLAY=:99
export PULSE_SERVER=unix:/run/pulse/native

# ── 4. Start the recorder Node.js service ─────────────────────────
echo "[START] Starting recorder service..."
echo "========================================="
exec node /app/recorder-service.js
