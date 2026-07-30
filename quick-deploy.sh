#!/bin/bash
set -e

echo "🚀 EduSuite LMS Quick Deployment"
echo "=================================="

# Generate CHAT_ENCRYPTION_KEY if missing
if ! grep -q "CHAT_ENCRYPTION_KEY=" .env.production || grep -q "CHAT_ENCRYPTION_KEY=$" .env.production; then
    echo "📝 Generating CHAT_ENCRYPTION_KEY..."
    KEY=$(openssl rand -hex 32)
    echo "CHAT_ENCRYPTION_KEY=$KEY" >> .env.production
fi

# Backend dependencies
echo "📦 Installing backend dependencies..."
cd backend
npm install --production

# Frontend dependencies & build
echo "📦 Installing frontend dependencies..."
cd ../frontend
npm install
echo "🔨 Building frontend..."
npm run build

# Migrations
echo "💾 Running database migrations..."
cd ../backend
npm run migrate

# Create directories
echo "📁 Creating upload directories..."
mkdir -p uploads/{avatars,study-materials,assignments,thumbnails}
mkdir -p class-recordings
chmod -R 755 uploads class-recordings

# PM2 restart
echo "🔄 Restarting PM2 process..."
cd ..
if pm2 list | grep -q "edusuite-backend"; then
    pm2 restart edusuite-backend
else
    cd backend
    pm2 start src/server.js --name edusuite-backend --node-args="--max-old-space-size=4096"
    cd ..
fi

pm2 save
sleep 2

echo ""
echo "✅ DEPLOYMENT COMPLETE!"
echo "=================================="
pm2 list | grep edusuite
echo ""
echo "View logs: pm2 logs edusuite-backend"
