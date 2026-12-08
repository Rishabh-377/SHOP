#!/usr/bin/env bash
# ============================================
# PostgreSQL Backup Script for SHOP E-Commerce
# ============================================
#
# Usage:
#   ./scripts/backup-db.sh
#
# Environment variables required:
#   DATABASE_URL  - PostgreSQL connection string
#
# Optional:
#   BACKUP_DIR    - Directory to store backups (default: ./backups)
#   BACKUP_RETAIN_DAYS - Days to retain backups (default: 30)
#
# This script:
#   1. Creates a timestamped pg_dump backup
#   2. Compresses it with gzip
#   3. Verifies the backup is non-empty
#   4. Removes backups older than BACKUP_RETAIN_DAYS
#
# For production, schedule this via cron:
#   0 2 * * * /path/to/scripts/backup-db.sh >> /var/log/shop-backup.log 2>&1

set -euo pipefail

# Configuration
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETAIN_DAYS="${BACKUP_RETAIN_DAYS:-30}"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/shop_backup_${TIMESTAMP}.sql.gz"

# Validate environment
if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL is not set"
  exit 1
fi

# Create backup directory
mkdir -p "${BACKUP_DIR}"

echo "[$(date)] Starting database backup..."

# Run pg_dump and compress
pg_dump "${DATABASE_URL}" --no-owner --no-acl --clean --if-exists | gzip > "${BACKUP_FILE}"

# Verify backup
BACKUP_SIZE=$(stat -f%z "${BACKUP_FILE}" 2>/dev/null || stat --printf="%s" "${BACKUP_FILE}" 2>/dev/null)
if [ "${BACKUP_SIZE}" -lt 100 ]; then
  echo "ERROR: Backup file is suspiciously small (${BACKUP_SIZE} bytes). Backup may have failed."
  exit 1
fi

echo "[$(date)] Backup created: ${BACKUP_FILE} (${BACKUP_SIZE} bytes)"

# Cleanup old backups
if [ "${RETAIN_DAYS}" -gt 0 ]; then
  DELETED=$(find "${BACKUP_DIR}" -name "shop_backup_*.sql.gz" -mtime +"${RETAIN_DAYS}" -delete -print | wc -l)
  echo "[$(date)] Cleaned up ${DELETED} backup(s) older than ${RETAIN_DAYS} days"
fi

echo "[$(date)] Backup complete."
