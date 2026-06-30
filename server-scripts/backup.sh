#!/bin/bash
# Backup Script - Server Side Only
# Creates backup of database and files

set -e

BACKUP_DIR="/opt/backups/language-lms"
DATE=$(date +%Y%m%d-%H%M%S)
DB_NAME="${DB_NAME:-language_lms}"
DB_USER="${DB_USER:-lmsuser}"

log() {
    echo "[$(date +'%Y-%m-%d %H:%M:%S')] $1"
}

mkdir -p "$BACKUP_DIR"

log "Creating backup: $DATE"

# Backup database
log "Backing up database..."
docker exec lms-postgres pg_dump -U "$DB_USER" "$DB_NAME" | gzip > "$BACKUP_DIR/db-$DATE.sql.gz"

# Backup uploads
log "Backing up uploads..."
tar -czf "$BACKUP_DIR/uploads-$DATE.tar.gz" -C /opt/language-lms/backend uploads

# Backup recordings
log "Backing up recordings..."
tar -czf "$BACKUP_DIR/recordings-$DATE.tar.gz" -C /opt/language-lms/backend class-recordings

# Remove old backups (keep last 7 days)
log "Cleaning old backups..."
find "$BACKUP_DIR" -name "*.gz" -mtime +7 -delete

log "Backup complete: $BACKUP_DIR"
