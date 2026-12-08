#!/usr/bin/env bash
# ============================================
# PostgreSQL Restore Script for SHOP E-Commerce
# ============================================
#
# Usage:
#   ./scripts/restore-db.sh <backup-file.sql.gz>
#
# Environment variables required:
#   DATABASE_URL - PostgreSQL connection string for the TARGET database
#
# WARNING: This will DROP and recreate all tables in the target database.

set -euo pipefail

BACKUP_FILE="${1:-}"

if [ -z "${BACKUP_FILE}" ]; then
  echo "Usage: ./scripts/restore-db.sh <backup-file.sql.gz>"
  echo ""
  echo "Available backups:"
  ls -la backups/shop_backup_*.sql.gz 2>/dev/null || echo "  No backups found in ./backups/"
  exit 1
fi

if [ ! -f "${BACKUP_FILE}" ]; then
  echo "ERROR: Backup file not found: ${BACKUP_FILE}"
  exit 1
fi

if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL is not set"
  exit 1
fi

echo "WARNING: This will restore ${BACKUP_FILE} into the database."
echo "         All existing data in the target database will be overwritten."
echo ""
read -p "Are you sure? Type 'yes' to continue: " CONFIRM

if [ "${CONFIRM}" != "yes" ]; then
  echo "Aborted."
  exit 0
fi

echo "[$(date)] Starting database restore from ${BACKUP_FILE}..."

gunzip -c "${BACKUP_FILE}" | psql "${DATABASE_URL}"

echo "[$(date)] Restore complete. Verifying..."

# Quick verification
TABLE_COUNT=$(psql "${DATABASE_URL}" -t -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';" | tr -d ' ')
echo "[$(date)] Verification: ${TABLE_COUNT} tables found in database."

echo "[$(date)] Restore finished successfully."
