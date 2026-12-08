# SHOP - Modern Headless E-Commerce Platform

A production-grade, high-performance headless e-commerce storefront and secure admin panel built from scratch with Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, Prisma ORM, Zustand, and Stripe Elements.

---

## 🌟 Key Architecture & Features

- **Storefront & Catalog**: Server-rendered catalog with responsive product grid, dynamic SEO metadata, and JSON-LD product schemas.
- **Authoritative Server Pricing**: All monetary math is handled strictly in integer cents (`priceInCents`, `totalAmount`) to eliminate floating-point calculation errors. Frontend cart prices are never trusted.
- **PCI DSS Compliant Checkout**: Integrated with Stripe Elements. Raw credit card data never touches the application backend or database.
- **Persistent Shopping Cart**: Zustand store with `localStorage` persistence, stock boundary checks, and slide-out cart drawer.
- **Idempotent Stripe Webhooks**: Atomic transaction (`prisma.$transaction`) recording `Order` and snapshot `OrderItem` rows while automatically decrementing stock inventory on verified payment.
- **Enterprise Admin Portal**: Protected by Next.js edge middleware with signed JWT session tokens, bcrypt password hashing, order fulfillment status management, product catalog controls, and audit logging.
- **Security & Rate Limiting**: Built-in sliding window rate limiter on checkout and login endpoints, security response headers (HSTS, CSP, nosniff, DENY frame options), and structured JSON logging.

---

## 🚀 Quick Start (Local Development)

### 1. Clone & Install
```bash
git clone <repo-url>
cd SHOP
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
```
*The default `.env` is pre-configured with local SQLite (`file:./dev.db`) and demo credentials.*

### 3. Initialize & Seed Database
```bash
npx prisma db push
npm run seed
```
The seed populates a local demo catalog and customer profile. Create staff accounts separately using the provisioning command below.

### 4. Start Development Server
```bash
npm run dev
```
- **Storefront**: [http://localhost:3000](http://localhost:3000)
- **Admin Panel**: [http://localhost:3000/admin](http://localhost:3000/admin)

---

## 🧪 Testing & Quality Gates

```bash
# Run unit and integration test suite
npm test

# Run TypeScript type-checking
npx tsc --noEmit

# Run production build
npm run build
```

---

## Administrator access

Use the [administrator provisioning instructions](ARCHITECTURE.md#administrator-provisioning-and-session-cutover) before signing in at `/admin/login`.

---

## 📖 Additional Documentation

- **[`PRODUCTION_AUDIT.md`](./PRODUCTION_AUDIT.md)**: Comprehensive architectural and security audit.
- **[`DEPLOYMENT.md`](./DEPLOYMENT.md)**: Full production deployment guide (PostgreSQL migration, Stripe webhooks, Vercel).
- **[`FINAL_PROJECT_REPORT.md`](./FINAL_PROJECT_REPORT.md)**: Executive engineering summary and deliverables verification.
