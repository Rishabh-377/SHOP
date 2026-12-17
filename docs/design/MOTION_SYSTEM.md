# SHOP motion system

Motion should explain navigation, depth and progression. Core durations are 200ms for press, 400ms for hover and drawer, and 800ms for deliberate entrance. Entrance uses cubic-bezier(0.16, 1, 0.3, 1), standard uses cubic-bezier(0.4, 0, 0.2, 1), and exit uses cubic-bezier(0.4, 0, 1, 1).

| Scope | Behavior |
| --- | --- |
| Homepage | Short hero mask and card assembly, bounded scroll transforms, contrast-safe stage, one desktop sticky horizontal scene, batched image reveals and footer title |
| Catalog | Lightweight image reveals and fine-pointer image zoom |
| Product detail | Normal document flow, image enlargement and fine-pointer magnification when the image has sufficient resolution |
| Cart | Short slide. Focus, Escape and backdrop dismissal must work independently |
| Sensitive routes | Standard form and status feedback. Cinematic motion must stay off checkout, payment status, identity verification and admin security |

The GSAP/ScrollTrigger implementation must load only for editorial scenes and use scoped lifecycle cleanup. Native scrolling, deep links and history must remain available. Scrub smoothing should be around 0.55s. The horizontal scene must expose a skip path and switch to native flow on narrow screens or reduced motion. The marquee must pause on request, offscreen or in hidden tabs. Server-rendered essential content must remain readable if the enhancement fails. No synthetic success transitions.

QA must check keyboard focus through the horizontal scene, the system preference and the visitor control, repeated route entry, hidden-tab pause, and responsive resizing. Compare production build lab traces using the same fixture, browser and viewport.

[GSAP license](https://gsap.com/standard-license/) · [ScrollTrigger](https://gsap.com/docs/v3/Plugins/ScrollTrigger/) · [WCAG pause requirements](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide)


## Merchant controls and preview

- Hero entrance and scroll toggles the headline mask, card assembly and viewport-dependent card transforms.
- Scroll-driven collection toggles desktop sticky motion. Native touch and keyboard scrolling remain available.
- Moving marquee toggles the animation. Pausing returns to the readable full message. The offscreen and hidden-tab states also show static copy.
- Decorative accents and reveals toggles the wash, stamp, dial, card/content reveals and decorative hover motion. Form and status feedback must remain usable.

Visitor and system reduced-motion preferences take precedence. Explicit reduced-motion preview uses the same CSS rules and must keep private interactions read-only.


## Pointer refinement

Pointer effects are a separate Studio setting. Saved profiles without the setting inherit their existing decorative accents preference when loaded. Visitors can override all decorative effects with reduced motion. Pointer effects must require a primary hover-capable fine pointer and mouse or pen input.

| Surface | Behavior and limit |
| --- | --- |
| Hero and story CTAs | A visual face moves up to about 9px horizontally and 6px vertically. The link hit area and keyboard focus stay fixed. |
| Hero cards | The composition applies up to 23px of depth motion. Individual cards tilt within a nominal 9° yaw and 7° pitch. Outer scroll, velocity, entrance and pointer transforms use separate elements. |
| Featured and story imagery | A small decorative ring tracks the pointer within the image while the native cursor stays visible. A localized wash follows the pointer in the dark collection. |
| Product imagery | The image shifts a few pixels by direction. One approved alternate image can load on first fine-pointer entry. The primary image remains the fallback. |
| Stamp and dial | Scroll rotation and pointer response compose on separate elements. These controls remain decorative. |

The pointer engine delegates input at scene boundaries. It reads current hit geometry once per animation frame and runs a damped spring only while a surface is moving. A hidden document, pointer loss, viewport changes or scene teardown must clear frames and styles. Loading, touch and reduced-motion states must remain usable with static content.

### Scroll refinement

Hero scroll velocity adds a short, bounded 13px response that settles independently. The story uses a small viewport-linked mask and desktop parallax. Headings reveal through a clip and short translation, while the first 16 unfiltered catalog entries use batched entrances. The stage darkens progressively and the footer dial and stamp rotate with their sections. Customer routes share a short incoming CSS transition, with opacity-only feedback on utility routes. Checkout, staff and identity controls retain their restrained behavior.

The native rail and desktop horizontal bounds remain in place. Motion requires no extra runtime dependency, decorative WebGL or continuous idle loop. QA should verify both pointer directions, natural return, touch and system/visitor overrides, resizing, route entries, thumbnail fallback and visibility after a failed script load.

### Scroll architecture and overlays

The showcase measures its track, rail and content height. On a fine-pointer desktop it uses the measured horizontal travel as the sticky section's scroll distance, provided the content fits below navigation. Resize observation recalculates the bounds. Short viewports and touch use the native horizontal rail. Focused cards are brought into view. The product information grid stays in normal flow.

Search, cart and the image viewer share a reference-counted document lock. The lock preserves the page position, contains overlay scrolling and makes storefront content inert. Escape, backdrop dismissal and route changes release it. Focus returns to the opening control when it still exists. Pointer effects pause while a blocking overlay is open. The showcase stays mounted so its measured geometry and scroll progress remain stable.

The gallery supports keyboard navigation, touch enlargement and a fallback for unavailable images. Pointer magnification requires a sufficiently large decoded image. Utility routes use short opacity feedback and immediate form focus styles. Payment handling and status remain independent of animation.

Run `npm run test:e2e` for the production-mode motion and overlay regressions. Set `SHOP_VISUAL_EVIDENCE` to a private output directory and run the test named “capture optional local visual evidence” to produce synthetic fixture screenshots, recordings and navigation timing measurements. These are local lab measurements.
