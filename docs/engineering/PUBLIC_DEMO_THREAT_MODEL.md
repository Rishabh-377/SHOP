# Public demo threat model

The public runtime protects operational records, staff identities, provider credentials and isolation between visitors. It serves an immutable synthetic catalog and keeps simulations in visitor cookies and browser storage.

| Threat | Control | Residual limitation |
| --- | --- | --- |
| Operational data or provider access | No runtime database config, Prisma and adapter guards, credential rejection, same-origin CSP and deny-by-default routes | Shared application code still compiles operational routes. New routes and imports require regression and egress checks |
| Staff, identity, payment and webhook access | Operational paths and Server Actions are denied. The public profile disables payments and mail | A routing regression could expose surface area. Direct denial tests are required |
| Cross-visitor order or branding access | Encrypted authenticated HTTP-only cookies with bounded expiry and private responses | A copied cookie can be replayed until expiry or secret rotation |
| CSRF and branding injection | Exact origin, bounded JSON body, same-site cookie, escaped text and predefined palettes | A same-origin XSS could act within a victim's session |
| Request floods | Process-wide rate limits, concurrency and connection caps, request/body/response timeouts and bounded cart sizes | Per-process limits reset on restart. Spoofable forwarding headers can affect visitor fairness. Provider-level protection remains relevant |
| Image abuse | Bundled original WebP assets, image allowlist and optimizer disabled | Static assets still consume bandwidth |
| Financial misrepresentation | Explicit simulation notices, illustrative GST and no provider execution or statutory documents | Demo results are unsuitable for accounting or tax use |

Public metadata and robots directives discourage indexing. The route allowlist and cookie isolation protect visitor data independently of crawler behavior. The runtime stores no operational or real financial records.

## Provider and incident boundaries

The PostgreSQL verification profile remains loopback-only and retains the existing reader audit. Neon documents that customers cannot revoke public execution of built-in large-object functions. Its credentials are incompatible with that audit and unnecessary for the bundled service. [Neon role limitations](https://neon.com/docs/manage/database-access#built-in-function-privileges)

Follow the [deployment runbook](../guides/PUBLIC_DEMO_DEPLOYMENT.md) for suspension, secret rotation, rollback and recovery. Independent CTO review and explicit owner authorization gate deployment.
