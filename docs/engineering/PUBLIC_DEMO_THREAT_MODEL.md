# Public demo threat model

## Assets and boundaries

Protect operational commerce records, staff identities, provider credentials and visitor isolation. The public database contains synthetic catalog data only. The public runtime has no operational secrets and uses a read-only role. The operator's direct connection stays outside Render.

## Controls

| Threat | Control | Remaining limitation |
| --- | --- | --- |
| Direct access to staff, identity, checkout or webhook APIs | Deny-by-default proxy and disabled provider configuration, mail and maintenance entry points | Future routes must be explicitly reviewed before allowlisting |
| Accidental connection to a real database | Exact database name, TLS requirement, marker check, read-only sessions and separate role | An operator can deliberately provision an incorrect empty database; verify project identity in the provider console |
| Cross-visitor order access | Encrypted authenticated HTTP-only cookies, no shared order lookup and bounded expiry | Stolen browser cookies can be replayed until expiry |
| CSRF and untrusted branding | Exact Origin check, same-site cookie, JSON body limit and text/palette validation | An XSS flaw could act as the visitor, so retain CSP and output escaping |
| Request floods and storage growth | Bounded in-process rate buckets, maximum request size, fixed catalog and cookie-only simulations | Limits reset on restart and are per process. Spoofable forwarding headers cannot bypass the aggregate cap but can reduce fairness. Render edge controls remain necessary for sustained attacks |
| Image abuse | Bundled original artwork and public-profile image allowlist | Image optimization consumes CPU and ephemeral disk |
| Financial misrepresentation | Explicit simulation disclosure, no provider credentials, no invoice issuance, no operational writes | Illustrative GST is unsuitable for legal or tax use |

All public routes carry noindex headers and robots disallows crawling. Search engines can ignore directives, so access controls protect private routes independently. Public demo sessions do not authorize staff access.

## Incident response

Disable the Render service manually, rotate the dedicated session secret and any exposed database credentials, review provider access logs and revoke the runtime role if necessary. Keep a protected backup of the synthetic database for investigation. Restore only into a dedicated demo database after owner approval.
