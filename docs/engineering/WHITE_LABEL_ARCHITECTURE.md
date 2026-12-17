# White-label storefront architecture

Each merchant runs one independent SHOP deployment with its own database, trusted origin, private keys, account and MFA material, mail transport and payment configuration. Storefront customization uses the same SQLite and PostgreSQL adapter as commerce; separate deployments are the isolation boundary.

| Record | Purpose |
| --- | --- |
| `storefront_workspace` | Singleton draft, optimistic version and current published revision ID |
| `storefront_revisions` | Immutable validated payload with actor and creation time; JSON `null` means default styling |
| `storefront_assets` | Immutable optimized WebP bytes, dimensions and first publication timestamp |
| Existing audit log | Draft saves, publishes, revision restores and resets |

The additive migrations create these tables without updating existing rows. A storefront without a published profile uses existing public store settings and the approved catalog presentation. Storefront copy is independent of pricing, shipping calculations, return eligibility, legal seller data and all historical snapshots.

## Trust and publication

The server validates the versioned profile with a strict schema. It applies approved internal destinations, HTTPS social hosts, palette contrast, field limits and approved font names. React renders content as text. Only staff with `settings.write` can open the studio, view unpublished images and save drafts. Each write rechecks the current session and permission. Publication, restore and reset also consume a fresh MFA approval. Identity edits remain private until that boundary. The transaction claims the expected workspace version, verifies asset references, records the revision and actor, and updates the public pointer. Stale editors must reload. Public rendering reads the current published profile on a new request. Draft preview uses protected, same-origin storefront primitives with purchasing controls suppressed.

Image uploads must be JPEG, PNG or WebP and at most 768 KiB, 4,194,304 pixels and 4096 pixels on either edge. The server decodes the raster, strips metadata and re-encodes a single-frame WebP up to 1600 pixels and 512 KiB. The library supports up to 48 optimizations. URLs are validated content hashes. Public assets are cacheable after first publication and remain available for historical revisions. Treat published media as public before enabling it; removing it from a page cannot retract already cached copies.

## Backup and portable configuration

A consistent database backup includes drafts, revisions and their images. Retain application secrets and encryption keys in the deployment’s protected secret store. Rehearse backup restore in a separate environment before a release. A version 1 JSON profile carries public copy, style settings and image references. For an independent deployment, upload the image files there and attach them in the editor. Missing image references are omitted during import. Merchant data, records and private keys require their respective operational backup procedures.

See the [merchant guide](../guides/MERCHANT_SETUP.md), [deployment runbook](../guides/DEPLOYMENT.md) and [motion system](../design/MOTION_SYSTEM.md).


Reclamation uses fresh MFA and live settings authorization in the same transaction as the deletion. It locks the workspace row before scanning the stored draft and revision references, serializing the check with upload, draft updates and publication. A successful request removes one never-published image and records its ID in the audit log. Historical and previously published references are retained across restores and resets.
