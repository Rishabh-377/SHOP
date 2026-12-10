# Headless E-Commerce MVP Project Plan

## Architecture Overview
- **Framework**: Next.js 15 (App Router, Server Components & Server Actions)
- **Styling**: Tailwind CSS (Mobile-first, responsive)
- **State Management**: Zustand with `persist` middleware (`localStorage`)
- **Database & ORM**: SQLite (`prisma/dev.db`) locally, seamlessly migratable to Neon/Supabase PostgreSQL
- **Payments**: Stripe Elements (PCI DSS compliant tokenization)
- **Security**: Next.js Middleware guarding `/admin/*`, environment-isolated secrets, integer currency calculations

---

## Phases & Deliverables

### Phase 1: Database Setup & Seed
- [x] Configure Prisma with SQLite for zero-config local development.
- [x] Create database schema for `User`, `Product`, `Order`, and `OrderItem`.
- [x] Seed catalog with initial production-grade products (`npm run seed`).

### Phase 2: Backend APIs
- [x] `GET /api/products`: Retrieve all active products.
- [x] `GET /api/products/[id]`: Retrieve single product with 404 handling.
- [x] `POST /api/cart/verify`: Authoritative server-side price calculation in cents.

### Phase 3: Storefront Catalog UI
- [x] `components/ProductCard.tsx`: Responsive product card with hover animations and formatted pricing.
- [x] `app/page.tsx`: Landing page with hero banner and responsive product grid.
- [x] `app/products/[id]/page.tsx`: Product detail page with image optimization and stock badges.

### Phase 4: Cart State Management
- [x] `store/cartStore.ts`: Persistent Zustand store with stock limits.
- [x] `components/CartDrawer.tsx`: Slide-out cart drawer with quantity adjustments and subtotal.
- [x] `components/Navbar.tsx`: Sticky navigation bar with live cart count badge.
- [x] `components/AddToCartButton.tsx`: Interactive button with visual feedback.

### Phase 5: Checkout Flow & Stripe Elements
- [x] `app/checkout/page.tsx`: 2-column checkout with shipping form & order breakdown.
- [x] `app/api/checkout/route.ts`: Authoritative PaymentIntent creation endpoint.
- [x] `components/CheckoutPaymentForm.tsx`: Stripe `PaymentElement` integration with double-charge prevention.
- [x] `app/checkout/success/page.tsx`: Order confirmation page with cart auto-clear.

### Phase 6: Admin Dashboard & Webhooks
- [x] `middleware.ts`: Security layer protecting `/admin/*` routes.
- [x] `app/admin/layout.tsx`: Dark-themed admin layout with dedicated sidebar navigation.
- [x] `app/admin/page.tsx`: Operational dashboard with total revenue, orders, and stock health.
- [x] `app/admin/orders/page.tsx`: Order data table with live fulfillment status toggle.
- [x] `app/admin/products/page.tsx`: Catalog inventory manager with product creation modal.
- [x] `app/api/webhooks/stripe/route.ts`: Webhook handler for `payment_intent.succeeded` with atomic inventory reduction.
