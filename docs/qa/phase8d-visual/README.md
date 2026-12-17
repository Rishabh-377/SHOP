# Phase 8D final acceptance visual evidence

These captures come from a production build with isolated synthetic SQLite fixtures and original SHOP illustrations. Protected routes in the general capture show their sign-in destinations. The signed-in captures below use the synthetic order owner. No live payment or external customer data was used.

## Focused acceptance

- [Populated checkout](authenticated/checkout-populated.webp)
- [Signed-in account](authenticated/account-authenticated.webp)
- [Signed-in order history](authenticated/orders-authenticated.webp)
- [Owned order details](authenticated/order-authenticated.webp)
- [Catalog illustration contact sheet](demo-catalog-contact.webp)

## Desktop and mobile

| Route | Desktop | Mobile |
| --- | --- | --- |
| home | [capture](after/desktop-home.webp) | [capture](after/mobile-home.webp) |
| catalog | [capture](after/desktop-catalog.webp) | [capture](after/mobile-catalog.webp) |
| product | [capture](after/desktop-product.webp) | [capture](after/mobile-product.webp) |
| wishlist | [capture](after/desktop-wishlist.webp) | [capture](after/mobile-wishlist.webp) |
| checkout | [capture](after/desktop-checkout.webp) | [capture](after/mobile-checkout.webp) |
| checkout-success | [capture](after/desktop-checkout-success.webp) | [capture](after/mobile-checkout-success.webp) |
| login | [capture](after/desktop-login.webp) | [capture](after/mobile-login.webp) |
| register | [capture](after/desktop-register.webp) | [capture](after/mobile-register.webp) |
| account | [capture](after/desktop-account.webp) | [capture](after/mobile-account.webp) |
| addresses | [capture](after/desktop-addresses.webp) | [capture](after/mobile-addresses.webp) |
| security | [capture](after/desktop-security.webp) | [capture](after/mobile-security.webp) |
| history | [capture](after/desktop-history.webp) | [capture](after/mobile-history.webp) |
| recovery | [capture](after/desktop-recovery.webp) | [capture](after/mobile-recovery.webp) |
| order | [capture](after/desktop-order.webp) | [capture](after/mobile-order.webp) |
| document | [capture](after/desktop-document.webp) | [capture](after/mobile-document.webp) |
| forgot | [capture](after/desktop-forgot.webp) | [capture](after/mobile-forgot.webp) |
| reset | [capture](after/desktop-reset.webp) | [capture](after/mobile-reset.webp) |
| verify | [capture](after/desktop-verify.webp) | [capture](after/mobile-verify.webp) |
| contact | [capture](after/desktop-contact.webp) | [capture](after/mobile-contact.webp) |
| faq | [capture](after/desktop-faq.webp) | [capture](after/mobile-faq.webp) |
| policy | [capture](after/desktop-policy.webp) | [capture](after/mobile-policy.webp) |
| shipping | [capture](after/desktop-shipping.webp) | [capture](after/mobile-shipping.webp) |
| returns | [capture](after/desktop-returns.webp) | [capture](after/mobile-returns.webp) |
| terms | [capture](after/desktop-terms.webp) | [capture](after/mobile-terms.webp) |

## Recordings

- [Homepage scroll](after/homepage-scroll.webm)
- [Product zoom](after/product-zoom.webm)
- [Modal scroll lock](after/modal-lock.webm)
- [Checkout](after/checkout.webm)
- [Route walkthrough](after/route-walkthrough.webm)
- [Mobile touch](after/mobile-touch.webm)

[Local navigation timings](after/performance.json) are a single Chrome lab run and remain sensitive to cache and machine load. Field INP is unmeasured.

The earlier evidence in commit `0a9733d` contains artwork of unverified provenance. It is retained in Git history for review and should not be reused for public distribution.

## Reproduce

Run `SHOP_VISUAL_EVIDENCE=<private-directory> SHOP_ACCEPTANCE_EVIDENCE=<private-directory> npm run test:e2e -- --grep 'capture optional local visual evidence|capture final acceptance evidence'` with Chromium installed or `SHOP_E2E_CHROME` set to Chrome's executable. The runner creates isolated fixtures and writes PNG screenshots and WebM recordings. The committed screenshots are WebP conversions.
