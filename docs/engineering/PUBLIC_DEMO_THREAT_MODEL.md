# Public demo threat model

## Assets and boundaries

Protect operational commerce records, staff identities, provider credentials and visitor isolation. The public database contains synthetic catalog data only. The public runtime has no operational secrets and uses a read-only role. The operator's direct connection stays outside Render.

## Controls

| Threat | Control | Remaining limitation |
| --- | --- | --- |
| Direct access to staff, identity, checkout or webhook APIs | Deny-by-default proxy and disabled provider configuration, mail and maintenance entry points | Future routes must be explicitly reviewed before allowlisting |
| Accidental connection to a real database | Exact database name, TLS requirement, operator-confirmed fingerprint, schema and record audit, marker and effective privilege checks | An operator can deliberately provision an incorrect empty database; verify project identity in the provider console |
| Cross-visitor order access | Encrypted authenticated HTTP-only cookies, no shared order lookup and bounded expiry | Stolen browser cookies can be replayed until expiry |
| CSRF and untrusted branding | Exact Origin check, same-site cookie, JSON body limit and text/palette validation | An XSS flaw could act as the visitor, so retain CSP and output escaping |
| Request floods and storage growth | Bounded in-process rate buckets, request size and body deadlines, HTTP response-lifetime concurrency, operation concurrency and database queue limits, fixed catalog and cookie-only simulations | Limits reset on restart and are per process. Spoofable forwarding headers cannot bypass the aggregate cap but can reduce fairness. Render edge controls remain necessary for sustained attacks |
| Image abuse | Bundled original artwork and public-profile image allowlist | Public builds disable optimization and serve bundled WebP files directly. Static traffic still consumes bandwidth |
| Financial misrepresentation | Explicit simulation disclosure, no provider credentials, no invoice issuance, no operational writes | Illustrative GST is unsuitable for legal or tax use |

The runtime rejects database ownership, elevated roles, role memberships, effective writes, schema creation, temporary object creation and access to unapproved tables or user routines. A separate operator controls migrations and grants. Health probes use process liveness without database queries. On-demand readiness may wake the database.

All public routes carry noindex headers and robots disallows crawling. Search engines can ignore directives, so access controls protect private routes independently. Public demo sessions do not authorize staff access.

## Incident response

Disable the Render service manually, rotate the dedicated session secret and any exposed database credentials, review provider access logs and revoke the runtime role if necessary. Keep a protected backup of the synthetic database for investigation. Restore only into a dedicated demo database after owner approval.


## Provider compatibility and architecture gate

Neon retains public execution of the built-in large-object write functions. A runtime role can create large objects there even when business table grants are read-only. The reader audit continues to reject this configuration. Local PostgreSQL and PgBouncer exercise the restricted-role design. Hosted deployment is blocked until the owner approves an architecture and its enforcement is validated. A bundled synthetic catalog would remove the public demo database credential and retain the existing operational PostgreSQL boundary. [Neon database access](https://neon.com/docs/manage/database-access#built-in-function-privileges)

Provisioning fingerprints PostgreSQL schema definitions against the reviewed migration prefix and checks the exact synthetic records. The schema signatures omit grants and ownership, which the separate runtime role audit checks. The signatures specialize in PostgreSQL 17 and can fail closed on provider-specific objects or catalog differences.
