# Public repository exposure audit

## Baseline and containment

GitHub reported a public repository with `main` as its default branch. The audited baseline is `ab9090fb69ce6956ec377e62acd0d8c3029ed29e`. All five hosted jobs passed. [Baseline CI](https://github.com/Rishabh-377/SHOP/actions/runs/50259923381)

The owner confirmed that the two affected Stripe sandbox credentials were invalidated and replacement values were saved locally. The owner checkout's staging configuration is ignored, untracked and mode `0600`. The audit did not read or test the replacements. The earlier exact-value search did not find the two old values in reachable Git blobs. This confirms neither historical validity nor use outside the repository.

## Findings

| Severity | Finding | Evidence and owner action |
| --- | --- | --- |
| High | Secret scanning and push protection are disabled | The repository API reported both disabled and the alert API returned a disabled-scanning response. Enable them and review initial alerts privately. The proposed CI check adds a local-format and tracked-file check after a commit reaches GitHub. [Secret scanning](https://docs.github.com/en/code-security/concepts/secret-security/secret-scanning) |
| High | Default branch lacks enforced review | The rules endpoint returned no applicable rules for `main`. Classic protection reported an unprotected branch. Require pull requests, independent review where staffing permits, current CI checks, resolved conversations and protections against force pushes and deletion. [Protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) |
| Medium | Private vulnerability intake is disabled | The repository reporting endpoint returned `enabled: false`. This branch proposes a security policy. Enable GitHub private vulnerability reporting and verify notification delivery before relying on it. [Private reporting setup](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository) |
| Medium | Public history includes non-privacy commit addresses | Two distinct author addresses outside GitHub's no-reply domain appear in inspected history. The audit records counts only. Confirm the authors' publication preferences and configure GitHub's no-reply address for future commits where appropriate. |
| Medium | Code reuse terms are undeclared | GitHub detected no project license and the baseline contains no root license. The owner should decide licensing after reviewing contributor and asset rights. [GitHub licensing guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository) |
| Low | Allowed Actions policy is broad | GitHub allows all actions. Checked-in actions use full commit SHAs, checkout disables credential persistence, token permissions default to read-only, and Actions cannot approve PRs. Consider limiting allowed Actions to reviewed publishers and enforcing SHA pins. |

No operational credential, raw customer record or database dump was confirmed in the public material scanned. These are findings from the specific inspection, with limits below.

## Inspection evidence

- Git was non-shallow. The scan included 151 reachable commits and 1,761 distinct blobs across local branches, remote branches, tags and 38 fetched GitHub PR heads. The expanded ref inventory totaled 101 refs, including symbolic aliases. A checksum-verified Gitleaks 8.30.1 run produced three patterns in the current tree and in history. The locations were the Phase 4 build fixture commands in [TASKS.md](TASKS.md). The values carry explicit fixture markers. The Razorpay integration test uses a provider-shaped sandbox ID with a mocked transport. Custom checks identified 114 database URL matches across distinct blob versions. They occurred in example configuration, test cases, disposable loopback fixtures and staging URL construction.
- The blob inventory checked for SQLite, PostgreSQL dump and common archive signatures and extensions. It found no database dump or archive candidate. The two ignored SQLite databases in the owner's local checkout were outside the published tree. Their contents were left untouched.
- macOS Vision OCR reviewed 142 distinct committed image blobs. Installed Chrome sampled 134 frames from 17 historical browser recording blobs. The review found no provider credential or non-fixture email candidate in those samples. The checked-in evidence covers synthetic storefront, checkout and merchant workflows. OCR and frame sampling can miss embedded or transient information.
- GitHub reported zero retained Actions artifacts, release assets, environments, repository webhooks, deployments and Actions repository secrets. The most recent main CI log scan found three generic key patterns in PostgreSQL build fixture settings. All had explicit fixture markers. Two historical workflow versions reference a GitHub `DATABASE_URL` secret by name. No value was present in the workflow and no Actions repository secret remains under that name. Expired, deleted or inaccessible historical logs and artifacts cannot be assessed from this inventory.
- The current workflow has read-only contents permissions, pinned Actions and PostgreSQL image digests, no privileged PR trigger, no deployment job and no artifact upload step. Its Prisma migrate deploy command targets a disposable CI database. Dependencies use a locked install with scripts disabled, an explicit native SQLite rebuild, lockfile provenance and separate full and production npm audits. Dependabot alerts and security updates are enabled. Its default-branch schedule groups compatible versions and reserves Prisma majors for manual migration. No workflow or repository setting was applied to cloud resources.

## Review checklist

1. Enable secret scanning, push protection and private vulnerability reporting. Review the initial results privately.
2. Require all five existing jobs before merging to `main`: Application and browser checks, PostgreSQL migrations and inventory concurrency, Dependency provenance and npm advisories, Public demo isolation and browser verification, and Database-free public demo and browser verification.
3. Keep workflow tokens read-only and reviews independent. Review an Actions allowlist, full SHA enforcement and contributor privacy settings.
4. Record the owner license decision separately. Keep genuine secrets, customer records, operational screenshots and database copies out of Git and GitHub artifacts.

This audit covers accessible Git objects and hosted metadata. Unreachable objects, deleted artifacts, external forks or copies, and material shared outside the repository remain outside the inspection.

## Checkout and staged-snapshot check limits

The CI and local check operate on one Git index snapshot. They cannot detect a secret present only in an intermediate commit. Use a redacted, history-aware scan of the PR commit range before publishing it. A later clean commit does not remove the older object or existing copies.

The check screens filenames, known binary signatures, common text dump markers and selected credential patterns. Text parsing skips binary blobs. It does not inspect screenshots, recordings, compressed payloads or arbitrary encodings. Continue manual media review and use the GitHub controls above. Authentication-secret matching is heuristic. It checks named fields, accepts canonical Base64 and Base64url encodings of sufficient length, and retains exact development fixture exceptions.
