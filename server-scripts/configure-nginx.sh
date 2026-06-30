#!/bin/bash
# Nginx Configuration Script - Server Side Only
# Configures Nginx to proxy to Docker containers

set -e

if [ "$EUID" -ne 0 ]; then 
    echo "ERROR: Run as root"
    exit 1
fi

log() {
    echo "[$(date +'%Y-%m-%d %H:%M:%S')] $1"
}

log "Configuring Nginx for Language LMS"

# Backup existing configuration
if [ -f /etc/nginx/sites-available/queenaxe.com ]; then
    log "Backing up existing configuration..."
    cp /etc/nginx/sites-available/queenaxe.com /etc/nginx/sites-available/queenaxe.com.backup-$(date +%Y%m%d-%H%M%S)
fi

# Create new configuration
log "Creating new Nginx configuration..."
cat > /etc/nginx/sites-available/queenaxe.com << 'EOF'
server {
    listen 80;
    server_name queenaxe.com www.queenaxe.com;
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 301 https://queenaxe.com$request_uri; }
}

server {
    listen 443 ssl http2;
    server_name queenaxe.com www.queenaxe.com;

    ssl_certificate /etc/letsencrypt/live/queenaxe.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/queenaxe.com/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    client_max_body_size 200M;

    # API Backend
    location /api {
        proxy_pass http://localhost:5001/api;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 600;
        proxy_send_timeout 600;
        proxy_buffering off;
    }

    # Socket.IO
    location /socket.io {
        proxy_pass http://localhost:5001/socket.io;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }

    # Class Recordings
    location /class-recordings {
        proxy_pass http://localhost:5001/class-recordings;
        proxy_set_header Host $host;
        proxy_set_header Range $http_range;
        proxy_set_header If-Range $http_if_range;
        proxy_http_version 1.1;
    }

    # Uploads
    location /uploads {
        proxy_pass http://localhost:5001/uploads;
        proxy_set_header Host $host;
    }

    # Frontend SPA
    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
EOF

# Enable site if not already enabled
if [ ! -L /etc/nginx/sites-enabled/queenaxe.com ]; then
    log "Enabling site..."
    ln -sf /etc/nginx/sites-available/queenaxe.com /etc/nginx/sites-enabled/
fi

# Test configuration
log "Testing Nginx configuration..."
nginx -t

# Reload Nginx
log "Reloading Nginx..."
systemctl reload nginx

log "Nginx configuration complete"
log "Site: https://queenaxe.com"

