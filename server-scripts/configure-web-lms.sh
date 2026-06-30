#!/bin/bash
# Configure web.queenaxe.com for LMS
# Run on VPS only

set -e

if [ "$EUID" -ne 0 ]; then 
    echo "ERROR: Run as root"
    exit 1
fi

log() {
    echo "[$(date +'%Y-%m-%d %H:%M:%S')] $1"
}

log "Configuring web.queenaxe.com for LMS"

# Backup existing configuration
if [ -f /etc/nginx/sites-available/web.queenaxe.com ]; then
    log "Backing up existing web.queenaxe.com configuration..."
    cp /etc/nginx/sites-available/web.queenaxe.com /etc/nginx/sites-available/web.queenaxe.com.backup-$(date +%Y%m%d-%H%M%S)
fi

# Create new configuration for web.queenaxe.com (LMS)
log "Creating new Nginx configuration for web.queenaxe.com..."
cat > /etc/nginx/sites-available/web.queenaxe.com << 'EOF'
server {
    listen 80;
    server_name web.queenaxe.com;
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 301 https://web.queenaxe.com$request_uri; }
}

server {
    listen 443 ssl;
    http2 on;
    server_name web.queenaxe.com;

    ssl_certificate /etc/letsencrypt/live/web.queenaxe.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/web.queenaxe.com/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    client_max_body_size 200M;

    # API Backend with CORS
    location /api {
        # Handle preflight requests
        if ($request_method = 'OPTIONS') {
            add_header 'Access-Control-Allow-Origin' 'https://web.queenaxe.com' always;
            add_header 'Access-Control-Allow-Credentials' 'true' always;
            add_header 'Access-Control-Allow-Methods' 'GET, POST, PUT, DELETE, OPTIONS' always;
            add_header 'Access-Control-Allow-Headers' 'Authorization, Content-Type, Accept, Origin, X-Requested-With' always;
            add_header 'Access-Control-Max-Age' 1728000;
            add_header 'Content-Type' 'text/plain; charset=utf-8';
            add_header 'Content-Length' 0;
            return 204;
        }

        add_header 'Access-Control-Allow-Origin' 'https://web.queenaxe.com' always;
        add_header 'Access-Control-Allow-Credentials' 'true' always;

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
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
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
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
EOF

# Enable site if not already enabled
if [ ! -L /etc/nginx/sites-enabled/web.queenaxe.com ]; then
    log "Enabling site..."
    ln -sf /etc/nginx/sites-available/web.queenaxe.com /etc/nginx/sites-enabled/
fi

# Test configuration
log "Testing Nginx configuration..."
nginx -t

# Reload Nginx
log "Reloading Nginx..."
systemctl reload nginx

log "Configuration complete"
log "LMS Site: https://web.queenaxe.com"

