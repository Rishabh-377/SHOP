# SHOP motion system

Motion should explain navigation, depth and progression. Core durations are 200ms for press, 400ms for hover and drawer, and 800ms for deliberate entrance. Entrance uses cubic-bezier(0.16, 1, 0.3, 1), standard uses cubic-bezier(0.4, 0, 0.2, 1), and exit uses cubic-bezier(0.4, 0, 1, 1).

| Scope | Behavior |
| --- | --- |
| Homepage | Short hero mask and card assembly, bounded scroll transforms, contrast-safe stage, one desktop sticky horizontal scene, batched image reveals and footer title |
| Catalog | Lightweight image reveals and fine-pointer image zoom |
| Product detail | Gallery crossfade, optional desktop stickiness and still mobile fallback |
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
