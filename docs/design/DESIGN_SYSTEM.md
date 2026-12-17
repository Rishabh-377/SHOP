# SHOP storefront design system

SHOP uses a single editorial system with expressive product photography, measured motion and merchant-editable content. All transactional values remain authoritative server data.

| Tokens | Values |
| --- | --- |
| Approved typography | Roobert, sans-serif. 19px base, weight 500, 19px compact line height |
| Shipped family | DM Sans Variable, OFL-1.1, with system sans fallback. Roobert must require an appropriate license |
| Text scale | 10 / 13 / 14 / 15 / 19 / 30 / 40 / 50px |
| Text colors | Primary #222423, secondary #847a6b, tertiary #fff, inverse #f7f5f2 |
| Surfaces | Base #000, muted #e8e2d9, raised #f7a4d4, strong #5c8afd |
| Space | 6 / 7 / 7.5 / 8 / 9 / 12 / 18 / 20px |
| Radius | 6 / 12 / 24 / 999px |
| Core motion | 200 / 400 / 800ms |

Normal body copy must target 4.5:1 contrast and use a wrapped line height near 1.5. Large display copy may use the compact scale and a responsive clamp. The warm secondary primitive is decorative unless its tested contrast qualifies. Forms and prices must keep strong semantic text. Section spacing should use multiples of the approved spacing.

| Family | Anatomy and interaction |
| --- | --- |
| Navigation | Menu and catalog, wordmark, search, wishlist, account and bag. Desktop and mobile must retain the same actions. Focus must stay unobscured. Long wordmarks must truncate visibly while retaining an accessible name. |
| Buttons and links | Explicit labels, clear hierarchy, active press feedback and visible focus. Disabled and loading states must remain distinguishable. Associated errors and status updates must stay readable. |
| Product cards | Image with reserved aspect, title, price, availability and an independent wishlist button. Image zoom and arrows should be decorative. Images must have safe fallbacks. Touch must not require hovering. |
| Galleries and drawers | Real labels and direct controls. Modal interactions must handle Escape, focus trapping, focus return and scroll restoration. Empty carts stay actionable. |
| Editorial content | Headlines, photography and short plain text. Merchant-supplied claims must stay verifiable. No placeholder awards or fake product data. |
| Checkout and accounts | Transaction progress, disclosures, issue states and ownership must remain clear. Immersive motion must stay off these routes. |

## QA checklist

- Check desktop and 320, 390, 768, 1024, 1440 and 1920px widths.
- Test keyboard, pointer, touch, long labels and missing images.
- Test focus, reduced motion and no-JavaScript content.
- Existing merchant settings must remain the fallback. Merchant bytes and text must pass schema and upload validation.
- User colors must pass semantic contrast checks. Arbitrary CSS, HTML, scripts and remote image fetches must be rejected.
- Verify existing checkout, order and staff workflows remain intact.

[Motion implementation](MOTION_SYSTEM.md)
