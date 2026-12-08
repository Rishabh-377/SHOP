# Production Deployment Guide: SHOP Platform

This guide details the exact steps for deploying the SHOP e-commerce platform to a production environment (such as Vercel, AWS ECS, Railway, or Render) with managed PostgreSQL and Stripe live keys.

---

## 1. Prerequisites & Provisioning

1. **Production Database**: Provision a managed PostgreSQL instance (e.g., [Neon](https://neon.tech), [Supabase](https://supabase.com), or AWS RDS).
2. **Stripe Account**: Access your live [Stripe Dashboard](https://dashboard.stripe.com) to retrieve your API credentials and register your production webhook endpoint.
3. **Hosting Platform**: Connect your GitHub repository to [Vercel](https://vercel.com) or your preferred hosting provider.

---

## 2. Environment Variables Configuration

Set the following environment variables in your production hosting dashboard:

| Variable | Description | Example / Note |
| :--- | :--- | :--- |
| `NODE_ENV` | Environment mode | `production` |
| `DATABASE_URL` | PostgreSQL connection pool URL | `postgresql://user:pass@ep-cool-db.neon.tech/shop?sslmode=require` |
| `AUTH_SECRET` | 32+ char random string for JWT signing | `openssl rand -base64 32` |
| `STRIPE_SECRET_KEY` | Live Stripe Secret Key | `sk_live_...` |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Live Stripe Publishable Key | `pk_live_...` |
| `STRIPE_WEBHOOK_SECRET` | Live Stripe Webhook Endpoint Secret | `whsec_...` |
| `NEXT_PUBLIC_APP_URL` | Canonical production domain | `https://www.yourdomain.com` |

---

## 3. Database Migration Path (SQLite &rarr; PostgreSQL)

When switching from local SQLite to production PostgreSQL:

1. **Update Datasource Provider**:
   In `prisma/schema.prisma`:
   ```prisma
   datasource db {
     provider = "postgresql"
     url      = env("DATABASE_URL")
   }
   ```

2. **Deploy Database Schema**:
   In your CI/CD deployment pipeline or terminal:
   ```bash
   npx prisma db push
   # Or using migrations:
   # npx prisma migrate deploy
   ```

3. **Provision administrators** using the [trusted operator procedure](ARCHITECTURE.md#administrator-provisioning-and-session-cutover). The demo seed is restricted to local SQLite development.

---

## 4. Stripe Production Webhook Configuration

1. In the **Stripe Dashboard &rarr; Developers &rarr; Webhooks**:
2. Click **Add Endpoint** and enter your production URL:
   `https://www.yourdomain.com/api/webhooks/stripe`
3. Select the events to listen to:
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`
   - `payment_intent.canceled`
4. Copy the **Signing secret** (`whsec_...`) and set it as `STRIPE_WEBHOOK_SECRET`.

---

## 5. Pre-Flight Production Checklist

- [ ] All automated tests pass (`npm test`).
- [ ] TypeScript validation passes (`npx tsc --noEmit`).
- [ ] Production build compiles with zero errors (`npm run build`).
- [ ] `AUTH_SECRET` is a cryptographically strong 32+ character random string.
- [ ] Administrator accounts use unique provisioned credentials, and any previously seeded administrator has been remediated.
- [ ] HTTPS is enforced on custom domain with valid SSL certificate.
- [ ] Stripe live keys are tested with a \$1 real transaction and refunded.
