#!/bin/bash
# deploy_custom.sh — Package and deploy final code fixes to VPS

set -e

HOST="31.97.60.80"
USER="root"
PASSWORD="/WnV+be@qyL2cH5U"
VPS_DIR="/var/www/web.queenaxe.com"
TAR_FILE="lms_deploy.tar.gz"

echo "========================================="
echo "🏗️  0. Building frontend locally..."
echo "========================================="
(cd frontend && npm run build)

echo "========================================="
echo "📦 1. Creating deployment package..."
echo "========================================="
tar --exclude='node_modules' \
    --exclude='.git' \
    --exclude='frontend/node_modules' \
    --exclude='backend/node_modules' \
    --exclude='uploads' \
    --exclude='class-recordings' \
    --exclude='.env' \
    --exclude='*.env' \
    -czf $TAR_FILE backend frontend docker-compose.yml

echo "========================================="
echo "🚀 2. Uploading tarball to VPS..."
echo "========================================="
sshpass -p "$PASSWORD" scp -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -o ServerAliveCountMax=5 $TAR_FILE $USER@$HOST:/root/

echo "========================================="
echo "🔧 3. Extracting and deploying remote containers..."
echo "========================================="
sshpass -p "$PASSWORD" ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -o ServerAliveCountMax=5 $USER@$HOST << EOF
  cd /root
  mkdir -p $VPS_DIR
  tar -xzf $TAR_FILE -C $VPS_DIR
  rm $TAR_FILE
  
  cd $VPS_DIR
  echo "[REMOTE] Stopping old containers..."
  docker-compose down
  
  echo "[REMOTE] Rebuilding backend and frontend containers..."
  docker-compose build backend
  docker-compose build frontend
  
  echo "[REMOTE] Starting application..."
  docker-compose up -d
  
  echo "[REMOTE] Cleaning up untagged images..."
  docker image prune -f
  
  echo "[REMOTE] Status of containers:"
  docker-compose ps
EOF

echo "========================================="
echo "🧹 4. Cleaning up local tarball..."
echo "========================================="
rm -f $TAR_FILE

echo "========================================="
echo "✅ DEPLOYMENT COMPLETE!"
echo "🌐 Site: https://web.queenaxe.com"
echo "========================================="
