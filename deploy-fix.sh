#!/bin/bash
# deploy-fix.sh — Full rebuild and deploy to VPS with all recording/meeting fixes
# Usage: ./deploy-fix.sh

set -e

VPS_HOST="31.97.60.80"
VPS_USER="root"
VPS_PASSWORD='/WnV+be@qyL2cH5U'
VPS_DIR="/var/www/web.queenaxe.com"

echo "🚀 Deploying LMS with recording & meeting fixes to $VPS_HOST..."

run_remote() {
    sshpass -p "$VPS_PASSWORD" ssh -o StrictHostKeyChecking=no "$VPS_USER@$VPS_HOST" "$1"
}

copy_to_vps() {
    sshpass -p "$VPS_PASSWORD" rsync -avz \
      --exclude 'node_modules' \
      --exclude '.git' \
      --exclude 'uploads' \
      --exclude 'class-recordings' \
      --exclude 'class-recordings-tmp' \
      --exclude '.env' \
      -e "ssh -o StrictHostKeyChecking=no" \
      "$1" "$VPS_USER@$VPS_HOST:$2"
}

echo ""
echo "📦 Syncing backend source (includes recording & mediasoup fixes)..."
copy_to_vps "./backend/src/" "$VPS_DIR/backend/src/"
copy_to_vps "./backend/package.json" "$VPS_DIR/backend/"
copy_to_vps "./backend/package-lock.json" "$VPS_DIR/backend/" 2>/dev/null || true
copy_to_vps "./backend/Dockerfile" "$VPS_DIR/backend/"

echo ""
echo "📦 Syncing frontend source (includes student video fix)..."
copy_to_vps "./frontend/src/" "$VPS_DIR/frontend/src/"
copy_to_vps "./frontend/dist/" "$VPS_DIR/frontend/dist/"
copy_to_vps "./frontend/index.html" "$VPS_DIR/frontend/"
copy_to_vps "./frontend/package.json" "$VPS_DIR/frontend/"
copy_to_vps "./frontend/package-lock.json" "$VPS_DIR/frontend/" 2>/dev/null || true
copy_to_vps "./frontend/vite.config.js" "$VPS_DIR/frontend/"
copy_to_vps "./frontend/tailwind.config.js" "$VPS_DIR/frontend/" 2>/dev/null || true
copy_to_vps "./frontend/postcss.config.js" "$VPS_DIR/frontend/" 2>/dev/null || true
copy_to_vps "./frontend/Dockerfile" "$VPS_DIR/frontend/"
copy_to_vps "./frontend/nginx.conf" "$VPS_DIR/frontend/"

echo ""
echo "📦 Syncing docker-compose.yml..."
copy_to_vps "./docker-compose.yml" "$VPS_DIR/"

echo ""
echo "🔧 Installing ffmpeg and ffprobe in backend container (for name overlay)..."

echo ""
echo "🔨 Stopping containers..."
run_remote "cd $VPS_DIR && docker-compose down --remove-orphans 2>&1 | tail -5"

echo ""
echo "🔨 Building backend (full rebuild with new recording service)..."
run_remote "cd $VPS_DIR && docker-compose build backend 2>&1 | tail -30"

echo ""
echo "🔨 Building frontend (includes student video fix)..."
run_remote "cd $VPS_DIR && docker-compose build frontend 2>&1 | tail -20"

echo ""
echo "🚀 Starting all services..."
run_remote "cd $VPS_DIR && docker-compose up -d"

echo ""
echo "⏳ Waiting 15s for services to start..."
sleep 15

echo ""
echo "📊 Container status:"
run_remote "cd $VPS_DIR && docker-compose ps"

echo ""
echo "📝 Backend startup logs (checking for recording/mediasoup init)..."
run_remote "docker logs lms-backend --tail=60 2>&1"

echo ""
echo "✅ Deployment complete!"
echo "🌐 Application: https://web.queenaxe.com"
echo ""
echo "📋 Quick verification:"
echo "   Recording fix: docker exec lms-backend ls /app/class-recordings/"
echo "   Logs:          docker logs lms-backend -f"
