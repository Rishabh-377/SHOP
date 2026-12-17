# Phase 8D visual evidence

Production builds using synthetic browser fixtures. Protected routes show the unauthenticated destination. Screenshots are WebP conversions of actual Chrome captures.

| Route | Desktop | Mobile |
| --- | --- | --- |
| home | [before](before/desktop-home.webp) · [after](after/desktop-home.webp) | [before](before/mobile-home.webp) · [after](after/mobile-home.webp) |
| catalog | [before](before/desktop-catalog.webp) · [after](after/desktop-catalog.webp) | [before](before/mobile-catalog.webp) · [after](after/mobile-catalog.webp) |
| product | [before](before/desktop-product.webp) · [after](after/desktop-product.webp) | [before](before/mobile-product.webp) · [after](after/mobile-product.webp) |
| wishlist | [before](before/desktop-wishlist.webp) · [after](after/desktop-wishlist.webp) | [before](before/mobile-wishlist.webp) · [after](after/mobile-wishlist.webp) |
| checkout | [before](before/desktop-checkout.webp) · [after](after/desktop-checkout.webp) | [before](before/mobile-checkout.webp) · [after](after/mobile-checkout.webp) |
| checkout success | [before](before/desktop-checkout-success.webp) · [after](after/desktop-checkout-success.webp) | [before](before/mobile-checkout-success.webp) · [after](after/mobile-checkout-success.webp) |
| login | [before](before/desktop-login.webp) · [after](after/desktop-login.webp) | [before](before/mobile-login.webp) · [after](after/mobile-login.webp) |
| register | [before](before/desktop-register.webp) · [after](after/desktop-register.webp) | [before](before/mobile-register.webp) · [after](after/mobile-register.webp) |
| account | [before](before/desktop-account.webp) · [after](after/desktop-account.webp) | [before](before/mobile-account.webp) · [after](after/mobile-account.webp) |
| addresses | [before](before/desktop-addresses.webp) · [after](after/desktop-addresses.webp) | [before](before/mobile-addresses.webp) · [after](after/mobile-addresses.webp) |
| security | [before](before/desktop-security.webp) · [after](after/desktop-security.webp) | [before](before/mobile-security.webp) · [after](after/mobile-security.webp) |
| history | [before](before/desktop-history.webp) · [after](after/desktop-history.webp) | [before](before/mobile-history.webp) · [after](after/mobile-history.webp) |
| recovery | [before](before/desktop-recovery.webp) · [after](after/desktop-recovery.webp) | [before](before/mobile-recovery.webp) · [after](after/mobile-recovery.webp) |
| order | [before](before/desktop-order.webp) · [after](after/desktop-order.webp) | [before](before/mobile-order.webp) · [after](after/mobile-order.webp) |
| order document | [before](before/desktop-document.webp) · [after](after/desktop-document.webp) | [before](before/mobile-document.webp) · [after](after/mobile-document.webp) |
| forgot | [before](before/desktop-forgot.webp) · [after](after/desktop-forgot.webp) | [before](before/mobile-forgot.webp) · [after](after/mobile-forgot.webp) |
| reset | [before](before/desktop-reset.webp) · [after](after/desktop-reset.webp) | [before](before/mobile-reset.webp) · [after](after/mobile-reset.webp) |
| verify | [before](before/desktop-verify.webp) · [after](after/desktop-verify.webp) | [before](before/mobile-verify.webp) · [after](after/mobile-verify.webp) |
| contact | [before](before/desktop-contact.webp) · [after](after/desktop-contact.webp) | [before](before/mobile-contact.webp) · [after](after/mobile-contact.webp) |
| faq | [before](before/desktop-faq.webp) · [after](after/desktop-faq.webp) | [before](before/mobile-faq.webp) · [after](after/mobile-faq.webp) |
| policy | [before](before/desktop-policy.webp) · [after](after/desktop-policy.webp) | [before](before/mobile-policy.webp) · [after](after/mobile-policy.webp) |
| shipping | [before](before/desktop-shipping.webp) · [after](after/desktop-shipping.webp) | [before](before/mobile-shipping.webp) · [after](after/mobile-shipping.webp) |
| returns | [before](before/desktop-returns.webp) · [after](after/desktop-returns.webp) | [before](before/mobile-returns.webp) · [after](after/mobile-returns.webp) |
| terms | [before](before/desktop-terms.webp) · [after](after/desktop-terms.webp) | [before](before/mobile-terms.webp) · [after](after/mobile-terms.webp) |

## Recordings

- [before checkout.webm](before/checkout.webm)
- [before homepage-scroll.webm](before/homepage-scroll.webm)
- [before modal-lock.webm](before/modal-lock.webm)
- [before product-zoom.webm](before/product-zoom.webm)
- [before route-walkthrough.webm](before/route-walkthrough.webm)
- [after checkout.webm](after/checkout.webm)
- [after homepage-scroll.webm](after/homepage-scroll.webm)
- [after mobile-touch.webm](after/mobile-touch.webm)
- [after modal-lock.webm](after/modal-lock.webm)
- [after product-zoom.webm](after/product-zoom.webm)
- [after route-walkthrough.webm](after/route-walkthrough.webm)

[Before timings](before/performance.json) · [After timings](after/performance.json)

| Page | Before LCP | After LCP | Before load | After load |
| --- | ---: | ---: | ---: | ---: |
| Desktop home | 400 ms | 400 ms | 104 ms | 107 ms |
| Desktop product | 52 ms | 64 ms | 36 ms | 35 ms |
| Mobile home | 400 ms | 416 ms | 80 ms | 84 ms |
| Mobile product | 40 ms | 72 ms | 27 ms | 28 ms |

The baseline uses commit `18c999ce8c7242f11bc298f196832281a2492d0e` with the same synthetic fixtures. One local Chrome run per viewport and page measured the correction snapshot. Timing is sensitive to cache and machine load. Field INP and hosting performance remain unmeasured.

[Synthetic catalog contact sheet](demo-catalog-contact.webp) shows the final local assets. The route walkthrough covers public pages and the sign-in destinations of protected pages.
