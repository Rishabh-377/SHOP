#!/usr/bin/env bash
# ============================================
# Safe PostgreSQL Migration Deployment Script
# ============================================
#
# Usage:
#   DATABASE_URL="postgresql://..." ./scripts/deploy-migrations.sh
#
# Requirements:
#   DATABASE_URL must be set to the target PostgreSQL connection string.
#
# This script uses `prisma migrate deploy` which:
#   - NEVER resets or drops existing tables
#   - Atomically applies pending migrations
#   - Fails safely if migration conflicts occur

set -euo pipefail

if [ -z "${DATABASE_URL:-}" ]; then
  echo "❌ ERROR: DATABASE_URL environment variable is not set."
  exit 1
fi

echo "🚀 [$(date)] Starting production migration deployment..."

# Deploy pending migrations
npx prisma migrate deploy --schema prisma/schema.postgresql.prisma

echo "🔍 [$(date)] Verifying database migration status..."
npx prisma migrate status --schema prisma/schema.postgresql.prisma

echo "✅ [$(date)] Migrations deployed and verified successfully."
