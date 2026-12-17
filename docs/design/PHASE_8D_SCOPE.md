# Phase 8D acceptance scope

| Original scope | Delivered behavior and limit |
| --- | --- |
| Configurable homepage sections, benefits and promotions | Merchant-managed hero images and message, featured collection by category, announcement and marquee, and one editorial story with image and destination. The order follows the approved design. A section builder, repeated promotional blocks and a dedicated benefits editor are deferred. |
| Hover, magnetic buttons and cursor tilt | Selected CTAs move magnetically, the hero cards tilt and layer in response to the pointer, and the collection and story use localized cursor rings. The dark collection uses a subtle spotlight. The stamp and dial respond to pointer and scroll. The native cursor stays visible. |
| Masks and parallax | The hero uses masked typography and bounded scroll-velocity response. The story image has its own scroll mask and desktop parallax. Catalog cards enter in batches. Product cards can crossfade to the first approved additional gallery image on a fine pointer. |
| Mobile behavior | The hero stacks and the collection uses a native touch rail. Fine-pointer effects and desktop story parallax are disabled for touch. Explicit preview, system and visitor reduced-motion preferences keep the scenes static. |
| Navigation customization | The merchant can append up to five approved internal destinations. Core shopping, account and support entry points remain in their existing positions. Arbitrary ordering or replacement of core controls is outside the current editor. |
| Onboarding | The studio provides five editing sections and resumable saved drafts. The merchant guide covers preview, credentials and deployment readiness. A guided wizard with tracked completion or provisioned infrastructure is deferred. |
| Preview | Hero, navigation, products, editorial content and footer share the storefront presentation. Catalog search, item navigation and account, wishlist and cart actions are unavailable inside the private preview. |

See the [merchant guide](../guides/MERCHANT_SETUP.md), [design system](DESIGN_SYSTEM.md) and [motion rules](MOTION_SYSTEM.md).

Storefront routes use an incoming CSS transition. Utility routes use opacity feedback without moving form controls. Motion controls in Studio include a separate pointer setting. Earlier profiles retain their decorative motion choice on load.

## Global motion and visual QA correction

- Product information stays in document flow. The desktop showcase measures its content and falls back to a native rail when it cannot fit.
- Search, cart and image overlays share scroll locking and focus handling. Product images support a keyboard-accessible viewer and resolution-aware pointer magnification.
- Storefront routes share incoming transitions. Transactional and identity routes retain restrained feedback.
- The synthetic catalog includes original illustrated assets for the travel tumbler, eye pillow and repair kit. Merchant records are outside demo provisioning. See [demo illustration provenance](DEMO_IMAGE_SOURCES.md).
- The optional visual capture uses isolated synthetic browser fixtures. Protected routes show their unauthenticated destination unless a separate authenticated journey is exercised.

See the [before and after visual evidence](../qa/phase8d-visual/README.md) for viewport captures, recordings and local timing comparisons.
