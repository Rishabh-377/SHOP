# Phase 8D.3 hosted public demo acceptance

Acceptance evidence for [Issue #39](https://github.com/Rishabh-377/SHOP/issues/39). The GitHub documentation baseline is `1475359e598f318e253a72549780a17c601c3f5f`, with all five [post-merge jobs](https://github.com/Rishabh-377/SHOP/actions/runs/50651559419) successful. The [public demo](https://shop-ecommerce-jis3.onrender.com) still serves the Singapore Render Free deploy `dep-dcidrelbedkc73ehr8u0`, from `0e3d3b673614eb7fb147617028abd3d307389e25`. These are different commits. Acceptance below applies to the hosted deploy.

## Original HTTP 502 investigation

On December 20, 2026, the first acceptance probes saw HTTP 502 with `x-render-routing: no-deploy`. A later root request also reached its 35-second client deadline. Subsequent responses to `/`, `/api/ready` and `/api/health` were HTTP 200. All times below are UTC.

| Evidence | Observation |
| --- | --- |
| Deploy history | A build failed December 18 at 07:06:08. Render recorded auto-deploy disabled at 07:15:13 and a successful replacement for the same source commit at 07:18:17. That replacement was still the live deploy. No new deploy or service-failure event was returned for the December 20 incident window. |
| Application logs | December 20 process launch at 16:41:21.255 and application listener at 16:41:33.451, a 12.196-second interval. No matching 502 was returned in the filtered request log. A response generated before a request reaches the application may not appear there. |
| Provider resource samples | Render returned no memory series samples before 16:42 in the queried 16:34–16:50 window. The first available usage sample was 107.5 MiB and the largest was 128.2 MiB, against a 512 MiB allocation. No OOM evidence appeared in the queried logs or events. Missing samples do not establish the exact prior resource state. |

The timing is consistent with a service wake or edge routing transition. The evidence does not isolate Render's internal trigger, and 12.196 seconds measures process launch to listening rather than visitor wait. [Render Free idle behavior](https://render.com/docs/free#spinning-down-on-idle) · [Render health checks](https://render.com/docs/health-checks)

## Hosted measurements

One natural-idle trial on December 21 began at 06:44:02 UTC. The harness made no periodic keep-alive requests and Render returned no pre-trial usage samples. The first request returned HTTP 200 with the SHOP storefront in **48.628 seconds**. Curl saw the first byte at 0.699 seconds. Use completed storefront delivery as the visitor-facing figure. Early response bytes can arrive while the service wakes.

Render logged the start command at 06:44:33.116 and the listener at 06:44:44.608, an **11.492-second** process interval. The interval between the client request and the listener was about 42.3 seconds. The provider did not expose an internal wake timestamp. This single trial measures one client and one wake.

| Warm endpoint | Completed responses | Client time to first byte | Client total |
| --- | --- | --- | --- |
| Storefront | 2 × HTTP 200 | 246–626 ms | 1,303–1,421 ms |
| Liveness | 2 × HTTP 200 | 502–970 ms | 504–970 ms |
| Merchant showcase | 2 × HTTP 200 | 450–1,437 ms | 603–1,494 ms |

Render's 60-second memory samples rose from **117.6 MiB** just after wake to **152.0 MiB** at the highest observed sample. The observed limit was **512 MiB**, so the highest sample used 29.7% of that allocation. Sampling may miss short peaks and these figures do not establish capacity at concurrent load. Render returned no HTTP latency or request-count points for this query. The warm figures are direct client samples. Separately, Render returned no app-side 5xx entries in the filtered acceptance window.

[Client measurements](http-measurements.json) · [Render resource samples](render-metrics.json)

## Browser acceptance

Hosted Chrome passed 22 checks in independent 1440 × 900 desktop and 390 × 844 touch contexts. The first pass did not confirm wishlist persistence after a click immediately following document load. The follow-up waited for client initialization and verified both the navbar count and the saved item after navigation. This leaves early interaction under a cold client load as an unconfirmed UX concern.

- Desktop search and category filtering worked. A desktop wishlist entry and active cart remained absent from the mobile visitor. The mobile visitor could add its own product using touch.
- Each visitor placed one synthetic order and could see only their own order on the tracking page. Desktop showed split CGST/SGST and a ₹1,501.50 total. Mobile showed IGST and a ₹2,709.00 total. Both contexts used Secure, HttpOnly, SameSite=Strict demo cookies.
- The desktop visitor changed the temporary store name and palette. Mobile still showed SHOP's original branding. The merchant showcase displayed fictional figures and no refund or inventory controls.
- All 12 read-only or empty-body boundary probes returned HTTP 404, covering staff, account and recovery pages, payment routes, payment webhook routes and operational maintenance. No account, real payment, email or financial mutation was attempted. The browser observed no cross-origin requests or uncaught page errors, and the deployed source requires payments and mail disabled and rejects operational credentials. Provider-side delivery and financial records were outside the verification scope.
- The successful journey observed 377 normal browser resource requests, including 10 demo API requests. The 12 negative route checks used a separate HTTP test context. Requests were limited to two synthetic visitors and the small timing sample, with no recurring probe or concurrency test.

| View | Desktop | Mobile |
| --- | --- | --- |
| Storefront | [Screenshot](desktop-storefront.png) | [Screenshot](mobile-storefront.png) |
| Illustrative checkout | [Screenshot](desktop-checkout.png) | [Screenshot](mobile-checkout.png) |
| Merchant showcase | [Screenshot with visitor-specific branding](desktop-merchant.png) | [Screenshot with default branding](mobile-merchant.png) |

[Browser assertions and response statuses](browser-results.json)

## Hosting options

| Option | Zero-cost eligibility and compatibility | Decision |
| --- | --- | --- |
| Render Free | The current Node service runs the custom HTTP request gate and keeps the entire middleware, route and session setup together. Free services sleep after 15 idle minutes. Render documents a wake of about a minute and a limited runtime allocation. [Free web services](https://render.com/docs/free) · [Compute plans](https://render.com/docs/compute-plans) | Keep this deployment for the public portfolio demo. Set first-visit expectations and retain the existing health and readiness paths. |
| Vercel Hobby | Fluid Compute may reduce cold starts, but there is no SHOP measurement on that platform. Hobby is limited to personal or non-commercial use. SHOP's public-demo environment validator explicitly rejects `VERCEL_ENV`. A standard Next.js Functions deployment would also need an equivalent for the custom Node admission gate, resource limits and cross-instance enforcement. [Vercel terms](https://vercel.com/legal/terms#4-hobby-plan) · [Fluid Compute](https://vercel.com/docs/fluid-compute) | Consider only if the actual use qualifies and a separately approved prototype can prove equivalent protections. |
| Koyeb Free | A 0.1 vCPU, 512 MB instance supports a closer Node/container evaluation, with one free instance in Frankfurt or Washington, D.C. and idle sleep after one hour. Validation requires a payment method. The longer idle threshold could reduce wake frequency. Actual SHOP latency and startup remain unmeasured. [Free instance limits](https://www.koyeb.com/docs/reference/instances#free-instances) · [Koyeb pricing FAQ](https://www.koyeb.com/docs/faqs/pricing) | Stronger candidate for a separate same-runtime comparison if the owner accepts verification and checks the billing constraints. |
| Cloudflare Workers Free | Its documented 10 ms CPU budget and 128 MB isolate memory limit differ from Node process accounting. The Next.js integration uses an adapter/runtime change and would need equivalent admission, session and route controls. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [Next.js on Workers](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/) | Keep as a portability study. A static caching experiment cannot substitute for the complete interactive journey. |

Keep the live deployment in place. Use one controlled cold visit after natural idle for future comparisons. Avoid keep-alive traffic and share only synthetic screenshots. Before any provider change, prove identical route denial, CSP, request and concurrency bounds, cookie flags, session isolation, pricing parity, and absence of database, payment and mail credentials. Independent CTO review is required before the owner closes Issue #39.
