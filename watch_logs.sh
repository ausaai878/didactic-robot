#!/bin/bash
# watch_logs.sh — Watch Android logcat + VPS backend logs side by side
# Run this AFTER connecting phone via USB/WiFi ADB
# Usage: bash watch_logs.sh

DEVICE=""

echo "=================================================="
echo "🔍 Waiting for Android device..."
while [ -z "$DEVICE" ]; do
  DEVICE=$(/Users/sachin/Library/Android/sdk/platform-tools/adb devices 2>/dev/null | grep -v "List of" | grep "device$" | awk '{print $1}' | head -1)
  [ -z "$DEVICE" ] && sleep 2
done
echo "✅ Device found: $DEVICE"

# Clear old logs
/Users/sachin/Library/Android/sdk/platform-tools/adb -s "$DEVICE" logcat -c 2>/dev/null
echo "✅ Logcat cleared"
echo ""
echo "=================================================="
echo "📱 LOGCAT (Android) — tags: ScreenStreamService, WebConsole, WebViewActivity, KeepAliveService"
echo "📡 All JS console.log calls appear as WebConsole"
echo "=================================================="
echo ""

# Stream logcat filtered to our app tags in foreground
/Users/sachin/Library/Android/sdk/platform-tools/adb -s "$DEVICE" logcat \
  ScreenStreamService:V \
  WebConsole:V \
  WebViewActivity:V \
  KeepAliveService:V \
  "*:S" \
  2>/dev/null &
LOGCAT_PID=$!

echo ""
echo "=================================================="
echo "🖥️  VPS BACKEND — /mobile-share socket events"
echo "=================================================="
echo ""

# Stream backend Docker logs filtered to mobile-share events
while true; do
  sshpass -p '/WnV+be@qyL2cH5U' ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=10 root@31.97.60.80 \
    "docker logs -f lms-backend 2>&1 | grep --line-buffered -E 'mobile-share|mobile-|web-waiting|web-registered|mobile-registered|origin=|⚠️'" 2>/dev/null
  echo "[Backend log stream ended — reconnecting in 3s...]"
  sleep 3
done &
BACKEND_PID=$!

echo "Both streams running. Press Ctrl+C to stop."
trap "kill $LOGCAT_PID $BACKEND_PID 2>/dev/null; exit 0" INT TERM
wait
