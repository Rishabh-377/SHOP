# PRODUCTION INFRASTRUCTURE GUIDE

Production release is on hold. The current verified operational workflow uses [loopback staging](STAGING_PAYMENTS.md) with disposable PostgreSQL. A hosted scheduler, Stripe delivery and refunds, and approved alert routing remain release gates.

Complete infrastructure setup guide for deploying SHOP e-commerce to production.

---

## Architecture Overview

```
┌─────────────────┐     ┌──────────────┐     ┌─────────────────┐
│   Custom Domain │────▶│    Vercel     │────▶│   PostgreSQL    │
│   (HTTPS/DNS)   │     │  (Next.js)   │     │ (Neon/Supabase) │
└─────────────────┘     └──────┬───────┘     └─────────────────┘
                               │
                        ┌──────┴───────┐
                        │    Stripe    │
                        │  (Payments)  │
                        └──────────────┘
```

**Environments:**

| Environment | Purpose | Database | Stripe | Domain |
|-------------|---------|----------|--------|--------|
| Development | Local dev | SQLite (`file:./dev.db`) | Test keys | `localhost:3000` |
| Staging | Pre-production testing | PostgreSQL (staging DB) | Test keys | `staging.yourdomain.com` |
| Production | Live customers | PostgreSQL (production DB) | Live keys | `yourdomain.com` |

---

## 1. PostgreSQL Setup

### Option A: Neon (Recommended for Vercel)

1. Create account at [neon.tech](https://neon.tech)
2. Create a new project named `shop-production`
3. Copy the connection string:
   ```
   postgresql://user:password@ep-xxx.region.aws.neon.tech/shop_db?sslmode=require
   ```
4. Create a separate **staging** project: `shop-staging`

### Option B: Supabase

1. Create project at [supabase.com](https://supabase.com)
2. Go to Settings → Database → Connection string (URI)
3. Copy the connection string with `?pgbouncer=true&connection_limit=1` for serverless

### Option C: AWS RDS / Railway / Render

Follow provider docs. Ensure:
- SSL enabled (`sslmode=require`)
- Connection pooling configured
- Automated backups enabled

### Prisma Schema Update

Before running migrations against PostgreSQL, update `prisma/schema.prisma`:

```prisma
datasource db {
  provider = "postgresql"  // Change from "sqlite"
  url      = env("DATABASE_URL")
}
```

> **IMPORTANT**: The schema currently uses `provider = "sqlite"`. You MUST change this to `"postgresql"` before deploying to staging or production. This change affects migration generation — run `npx prisma migrate dev --name switch-to-postgres` after changing.

### Run Migrations

```bash
# Against staging
DATABASE_URL="postgresql://..." npx prisma migrate deploy

# Against production
DATABASE_URL="postgresql://..." npx prisma migrate deploy
```

### Verify Migrations

```bash
DATABASE_URL="postgresql://..." npx prisma migrate status
```

### Seed Data (staging only)

```bash
DATABASE_URL="postgresql://..." npx prisma db seed
```

---

## 2. Environment Variables

### Required for Production

| Variable | Description | Example |
|----------|-------------|---------|
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://user:pass@host/db?sslmode=require` |
| `ADMIN_SECRET` | Admin login passphrase (min 8 chars) | `generate: openssl rand -base64 24` |
| `AUTH_SECRET` | JWT signing key (min 16 chars) | `generate: openssl rand -base64 32` |
| `STRIPE_SECRET_KEY` | Stripe secret key | `sk_live_...` |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Stripe publishable key | `pk_live_...` |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret | `whsec_...` |
| `NEXT_PUBLIC_APP_URL` | Full public URL (no trailing slash) | `https://yourdomain.com` |
| `LOG_LEVEL` | Logging level | `info` (recommended for production) |
| `NODE_ENV` | Node environment | `production` (set automatically by Vercel) |

### Generate Secrets

```bash
# Generate AUTH_SECRET
openssl rand -base64 32

# Generate ADMIN_SECRET
openssl rand -base64 24
```

### Configure in Vercel

```bash
# Using Vercel CLI
vercel env add DATABASE_URL production
vercel env add ADMIN_SECRET production
vercel env add AUTH_SECRET production
vercel env add STRIPE_SECRET_KEY production
vercel env add NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY production
vercel env add STRIPE_WEBHOOK_SECRET production
vercel env add NEXT_PUBLIC_APP_URL production
vercel env add LOG_LEVEL production
```

Or via Vercel Dashboard: Project → Settings → Environment Variables

> **CRITICAL**: Never commit secrets to the repository. The `.env` file is gitignored. Use `.env.example` as a reference template only.

---

## 3. Stripe Configuration

### Development / Staging (Test Mode)

Use the [Stripe sandbox setup and return-path checklist](STAGING_PAYMENTS.md#stripe-sandbox-setup) for the local rehearsal. The loopback Stripe CLI listener has its own webhook signing secret. Configure production event destinations only after release approval.

1. Go to [Stripe Dashboard](https://dashboard.stripe.com/test/apikeys)
2. Ensure "Test mode" toggle is ON
3. Copy **Secret key** (`sk_test_...`) → `STRIPE_SECRET_KEY`
4. Copy **Publishable key** (`pk_test_...`) → `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`

### Production (Live Mode)

1. Complete Stripe account activation (business details, bank account)
2. Toggle to "Live mode" in Stripe Dashboard
3. Copy **Secret key** (`sk_live_...`) → `STRIPE_SECRET_KEY`
4. Copy **Publishable key** (`pk_live_...`) → `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`

### Webhook Endpoint

#### Staging

```
https://staging.yourdomain.com/api/webhooks/stripe
```

#### Production

```
https://yourdomain.com/api/webhooks/stripe
```

#### Configure in Stripe

1. Go to [Stripe Webhooks](https://dashboard.stripe.com/webhooks)
2. Click "Add endpoint"
3. Enter your webhook URL
4. Select events:
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`
   - `payment_intent.canceled`
5. Copy the **Signing secret** (`whsec_...`) → `STRIPE_WEBHOOK_SECRET`

#### Verify Webhook

```bash
# Test with Stripe CLI
stripe listen --forward-to https://yourdomain.com/api/webhooks/stripe

# Or trigger a test event
stripe trigger payment_intent.succeeded
```

---

## 4. Vercel Deployment

### Initial Setup

```bash
# Install Vercel CLI
npm install -g vercel

# Login
vercel login

# Link project
vercel link

# Deploy to staging (preview)
vercel

# Deploy to production
vercel --prod
```

### Vercel Project Settings

In Vercel Dashboard → Project → Settings:

- **Framework Preset**: Next.js
- **Build Command**: `npm run prisma:generate -- --schema prisma/schema.postgresql.prisma && npm run build`
- **Output Directory**: `.next` (default)
- **Install Command**: `npm run security:lockfile && npm ci --ignore-scripts --no-audit --no-fund`
- **Node.js Version**: 24.x. Check the effective patch against `package.json`.
- **Root Directory**: `.` (default)

### Build Configuration

Installation disables lifecycle scripts. Generate Prisma explicitly for the target schema before building.

### Automatic Deployments

Keep deployment triggers disabled while production is on hold. Review hosting integration settings before enabling a preview or production deployment.

---

## 5. Custom Domain & HTTPS

### Add Domain in Vercel

1. Go to Vercel Dashboard → Project → Settings → Domains
2. Add your domain: `yourdomain.com`
3. Add `www.yourdomain.com` (redirect to apex)

### DNS Configuration

Add these records at your DNS provider:

| Type | Name | Value |
|------|------|-------|
| A | `@` | `76.76.21.21` |
| CNAME | `www` | `cname.vercel-dns.com` |

For staging:

| Type | Name | Value |
|------|------|-------|
| CNAME | `staging` | `cname.vercel-dns.com` |

### HTTPS

- Vercel provides automatic SSL certificates via Let's Encrypt
- HSTS header is configured in middleware (`Strict-Transport-Security`)
- No manual certificate management required

### Verify

```bash
curl -I https://yourdomain.com
# Should show:
# strict-transport-security: max-age=63072000; includeSubDomains; preload
# content-security-policy: default-src 'self'; ...
```

---

## 6. Monitoring

### Recommended: Sentry (Free tier available)

1. Create account at [sentry.io](https://sentry.io)
2. Create a Next.js project
3. Install SDK:
   ```bash
   npx @sentry/wizard@latest -i nextjs
   ```
4. Add to Vercel environment variables:
   - `SENTRY_DSN` — from Sentry project settings
   - `SENTRY_AUTH_TOKEN` — for source maps
5. Configure alerts for:
   - Error spike (>10 errors/minute)
   - New error types
   - Stripe webhook failures

### Alternative: Vercel Analytics + Log Drains

1. Enable Vercel Analytics in project settings
2. Configure Log Drains to forward to:
   - Datadog
   - Logflare
   - Better Stack (Logtail)

### Built-in Structured Logging

The application outputs JSON-structured logs via `src/lib/logger.ts`:

```json
{
  "level": "info",
  "message": "Order successfully created via Stripe Webhook",
  "timestamp": "2026-09-07T12:00:00.000Z",
  "context": { "orderId": "...", "paymentIntentId": "..." }
}
```

- Sensitive data (passwords, tokens, card numbers) is automatically redacted
- Debug logs are suppressed in production (`LOG_LEVEL=info`)
- Error stacks are omitted in production

### Health Check

The application responds to `GET /` — monitor with uptime services:
- [UptimeRobot](https://uptimerobot.com) (free)
- [Better Uptime](https://betteruptime.com)
- Vercel Speed Insights

---

## 7. Database Backups

### Managed Backups (Recommended)

| Provider | Backup Frequency | Retention |
|----------|-----------------|-----------|
| Neon | Continuous (point-in-time recovery) | 7 days (free) / 30 days (paid) |
| Supabase | Daily | 7 days |
| AWS RDS | Configurable | Up to 35 days |

### Manual Backup Script

```bash
# One-time backup
DATABASE_URL="postgresql://..." ./scripts/backup-db.sh

# Schedule via cron (daily at 2 AM)
0 2 * * * cd /path/to/project && DATABASE_URL="postgresql://..." ./scripts/backup-db.sh >> /var/log/shop-backup.log 2>&1
```

### Restore from Backup

```bash
DATABASE_URL="postgresql://..." ./scripts/restore-db.sh backups/shop_backup_20260907_020000.sql.gz
```

### Backup Verification Checklist

- [ ] Backup file is non-empty
- [ ] Restore to a test database succeeds
- [ ] All tables are present after restore
- [ ] Row counts match expected values

---

## 8. CI/CD Pipeline

The Phase 5D GitHub Actions workflow runs lint, type checking, both Prisma schema validations, unit tests, the configured production build and Chrome journeys, a disposable PostgreSQL migration and concurrency suite, and two dependency audits. It uses synthetic fixtures and requires no deployment secrets. Keep production database and Stripe credentials out of GitHub Actions. See [Phase 5D verification](../engineering/TASKS.md#phase-5d-dependency-security).

---

## 9. Database Migrations

### Development Workflow

```bash
# Create a new migration
npx prisma migrate dev --name <description>

# Apply migrations
npx prisma migrate dev
```

### Production Deployment

Migrations run via CI/CD. The `migrate-check` job verifies migration status.

For manual deployment:

```bash
# Check pending migrations
DATABASE_URL="postgresql://..." npx prisma migrate status

# Apply pending migrations (SAFE — never resets data)
DATABASE_URL="postgresql://..." npx prisma migrate deploy
```

> **CRITICAL**: Never run `prisma migrate dev` or `prisma migrate reset` against production. Only use `prisma migrate deploy`.

### Pre-deployment Checklist

- [ ] Migration has been tested locally
- [ ] Migration has been applied to staging
- [ ] Staging application works correctly
- [ ] Backup taken before production migration
- [ ] `prisma migrate deploy` runs successfully
- [ ] Application starts without errors after migration

---

## 10. Rollback Procedure

### Application Rollback (Vercel)

```bash
# List recent deployments
vercel ls

# Promote a previous deployment to production
vercel promote <deployment-url>

# Or via Vercel Dashboard:
# 1. Go to Deployments tab
# 2. Find the last known-good deployment
# 3. Click "..." → "Promote to Production"
```

### Database Rollback

If a migration must be reverted:

1. **Stop traffic** — put application in maintenance mode or revert app deployment first
2. **Restore from backup**:
   ```bash
   DATABASE_URL="postgresql://..." ./scripts/restore-db.sh backups/<latest-pre-migration-backup>.sql.gz
   ```
3. **Deploy previous application version** (using Vercel promote)
4. **Verify** — check application health and critical flows

### Rollback Decision Tree

```
Problem detected after deployment
    │
    ├── Application bug (no DB changes)?
    │   └── vercel promote <previous-deployment>
    │
    ├── Database migration caused issue?
    │   ├── 1. Promote previous app deployment
    │   ├── 2. Restore database from pre-migration backup
    │   └── 3. Verify application health
    │
    └── Infrastructure issue (DNS, Stripe, etc.)?
        └── Check Vercel status, Stripe status, DNS propagation
```

### Post-Rollback Verification

- [ ] Homepage loads
- [ ] Product catalog displays
- [ ] Cart operations work
- [ ] Checkout flow completes
- [ ] Admin dashboard accessible
- [ ] Stripe webhooks responding
- [ ] No errors in monitoring

---

## 11. Security Checklist

### Headers (configured in middleware)

- [x] `X-Frame-Options: DENY`
- [x] `X-Content-Type-Options: nosniff`
- [x] `Referrer-Policy: strict-origin-when-cross-origin`
- [x] `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- [x] `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
- [x] `Content-Security-Policy` (allows Stripe.js, blocks everything else)

### Authentication

- [x] Admin routes protected by JWT verification in middleware
- [x] Cookies: `httpOnly`, `secure` (production), `sameSite: lax`
- [x] JWT expiration: 14 days
- [x] Rate limiting on login (5/min), registration (5/min), checkout (10/min)

### Secrets

- [x] No secrets in source code (dev-only placeholders with clear naming)
- [x] Production requires all env vars to be set (Zod validation)
- [x] `.env` is gitignored
- [x] Debug logs suppressed in production

---

## 12. Production Launch Checklist

### Before Launch

- [ ] PostgreSQL database created and accessible
- [ ] Prisma schema updated to `provider = "postgresql"`
- [ ] Migrations applied to production database
- [ ] All environment variables set in Vercel
- [ ] Stripe live mode activated and keys configured
- [ ] Stripe webhook endpoint registered and verified
- [ ] Custom domain configured with DNS records
- [ ] HTTPS verified (automatic via Vercel)
- [ ] Monitoring service configured (Sentry recommended)
- [ ] Database backup schedule configured
- [ ] CI/CD pipeline passing on main branch
- [ ] `.env.example` reviewed — no real secrets present

### After Launch

- [ ] Homepage loads via custom domain
- [ ] Product catalog displays correctly
- [ ] Full checkout flow works (test purchase)
- [ ] Stripe webhook processes payment
- [ ] Order appears in admin dashboard
- [ ] Admin login works
- [ ] Security headers present in response
- [ ] Monitoring captures test error
- [ ] Database backup runs successfully

### Ongoing Operations

- [ ] Monitor error rates daily (first week)
- [ ] Review Stripe webhook delivery logs weekly
- [ ] Verify backup integrity monthly
- [ ] Rotate `AUTH_SECRET` and `ADMIN_SECRET` quarterly
- [ ] Review and update dependencies monthly
- [ ] Monitor Vercel usage and limits

---

## Quick Reference Commands

```bash
# Local development
npm run dev

# Run tests
npm test

# Lint
npm run lint

# Type check
npx tsc --noEmit

# Production build
npm run build

# Database migrations (development)
npx prisma migrate dev --name <description>

# Database migrations (production)
DATABASE_URL="..." npx prisma migrate deploy

# Database seed
npx prisma db seed

# Backup
DATABASE_URL="..." ./scripts/backup-db.sh

# Restore
DATABASE_URL="..." ./scripts/restore-db.sh backups/<file>.sql.gz

# Deploy to staging
vercel

# Deploy to production
vercel --prod

# Rollback
vercel promote <deployment-url>

# Stripe webhook testing
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```
