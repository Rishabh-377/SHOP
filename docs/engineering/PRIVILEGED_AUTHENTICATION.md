# Privileged authentication

## Threat model

| Threat | Control in the Phase 8A design |
| --- | --- |
| Stolen password or legacy cookie | A password starts a restricted transaction. Merchant entry requires an authenticated server-side session issued after TOTP. Existing unpaired accounts also require separately delivered activation authorization. |
| OTP brute force, reuse and concurrent submission | Database-backed account and trusted-ingress limits bound attempts across workers. A conditional update advances the authenticator's last accepted counter in the same transaction as authentication. |
| Enrollment takeover, factor replacement and compromised staff | Password and a separately authorized activation code protect initial enrollment. A fresh factor challenge protects replacement and administrator recovery. Role, identity and version are checked server-side. |
| Recovery code theft | Random one-time codes require the current password and only authorize restricted enrollment. Successful replacement revokes previous sessions and verifiers. |
| Session theft or fixation | Separate opaque restricted and full-session tokens, hashed at rest, rotate at privilege transitions. Short challenge lifetimes, idle and absolute session expiry, and version checks limit stolen tokens. |
| CSRF and altered form submissions | Server Actions enforce origin checks and receive same-site cookies. Forms validate the stage, actor, permission, and operation target server-side. |
| Database disclosure or key loss | Authenticator secrets use authenticated encryption with account and purpose binding. Operators hold encryption keys separately from the database and retain prior keys through rotation. |
| Unauthorized role changes and owner lockout | The staff permission matrix and final-owner guard remain authoritative. Existing owner activation and loss of all factors require a trusted operator and independent identity verification. |
| Financial operator compromise | Fresh verification is consumed within the sensitive operation. Existing refund self-approval restrictions and durable provider idempotency remain in effect. |

TOTP is susceptible to real-time phishing. The design uses the TOTP and HOTP standards and draws on OWASP and NIST guidance. [OWASP MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html) · [OWASP authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) · [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html) · [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238) · [RFC 4226](https://www.rfc-editor.org/rfc/rfc4226)

## Authentication and persistence

| State | Required proof and transition |
| --- | --- |
| Signed out | An allowed staff account with the correct password can create a restricted challenge. Password verification confers no merchant permissions. |
| Temporary password | The restricted flow requires a separately delivered activation code and a new password before generating a pending authenticator. |
| Existing staff activation | A trusted operator issues activation after independent identity verification. The code expires after 15 minutes and binds to the staff version. |
| Initial or recovery enrollment | Authorized activation or successful recovery creates a restricted challenge. The app generates a local QR and an encrypted pending secret. Confirmation consumes the challenge and issues a new session and recovery codes. |
| Authenticated replacement | Fresh verification creates a replacement challenge tied to the originating session ID, staff identity and version. Confirmation requires the original session cookie and a live database session. The existing factor remains active until confirmation commits. |
| Returning staff | A valid TOTP advances the stored counter, consumes the restricted challenge, and creates a new privileged session. |
| Recovery | The password and a recovery code revoke the existing factor, sessions and recovery codes and enter restricted enrollment. A new authenticator is required before merchant access. |
| Fresh verification | The password and a previously unused TOTP are submitted with the intended operation. The server applies authorization within the business transaction, with the actor, staff version, active session, operation and target captured in the guard. The check is consumed immediately and emits no reusable elevated token. |

Both database providers add `staff_authenticators`, `staff_challenges`, `staff_recovery_codes` and `staff_sessions`. Database transactions serialize overlapping account transitions. A conditional update advances each authenticator counter. Short-lived activation and authentication records are separate by purpose and digest namespace. Restricted login and enrollment expire after five minutes. Starting new authorized enrollment invalidates older pending challenges.

A 32-byte opaque bearer token is kept in the HttpOnly session cookie. The database holds a domain-separated digest and an independent record ID, assurance method, account version, creation, expiration, activity and revocation fields. A staff session lasts up to eight hours with a 30-minute idle timeout. Reads refresh activity at most once per minute. Signing out everywhere invalidates pending challenges. Revoking an individual session cancels its bound replacement challenge in the same transaction. Replacement confirmation and revocation take the same account lock. A confirmation that commits first rotates the factor, invalidates the old sessions and issues a new session. A revocation that commits first prevents confirmation. The current account role, permission matrix and version remain authoritative. Logged-in requests never use the former administrator JWTs. Customer sessions retain their existing flow.

Logout accepts only the browser's presented tokens and cancels the matching records by digest, even during a key failure. It clears the cookies and reports when it could not confirm database revocation. If shown this warning, sign in from a trusted device after keys and database access are restored, then revoke the earlier session.

OTPAuth 9.6.0 implements SHA-1 TOTP. SHOP uses 160-bit random seeds, six digits, 30-second steps and accepts the current step and one previous step. The server compares both eligible codes using Node's constant-time comparison. The tests cover RFC vectors, boundary behavior and simultaneous submission. Keep hosts synchronized with trusted time. QRCode 1.5.4 generates the provisioning image locally.

## Key custody

Set `SHOP_MFA_KEYS` to a JSON object mapping key IDs to canonical base64 encodings of independently generated 32-byte keys. `SHOP_MFA_ACTIVE_KEY` names the write key. Store these values separately from `AUTH_SECRET`, database backups and deployed source. Staff authentication fails closed when its key configuration is invalid or stored ciphertext fails authentication with the configured key ring. Keep encrypted backups and maintain separate, access-controlled key backups.

Each AES-256-GCM ciphertext carries its version, key ID, random nonce and authentication tag. Associated data binds the ciphertext to the staff account, key ID and pending or active purpose. Rotate by deploying old and new keys to every instance, then switch the active key ID. Successful authenticator use rewraps old ciphertext with the active key. Retain old material until the persisted authenticator inventory contains no old key references, pending challenges have expired, and required backup-retention periods permit removal. Keep key IDs unique across rotations.

Recovery codes have 128 random bits each and are displayed once after enrollment or regeneration. Store them offline. They expire after one year. The database keeps domain-separated SHA-256 verifiers. Give activation codes separately from passwords, after verifying the recipient. Both are secrets. Never include them in telemetry, URLs, support notes or audit details.

## Operation policy

| Operation | Existing boundary plus fresh verification |
| --- | --- |
| Staff creation, role or status changes, revocation and non-owner recovery | `staff.write`, owner checks and final-owner safeguards. Fresh verification occurs inside the staff transaction. |
| Password and factor changes and recovery code regeneration | Current staff account and session. A new password invalidates open sessions. A new authenticator is active only after confirmation. |
| Refund approval and execution | `refunds.approve`, a different requester and approver, verified payment evidence and an unspent approval. The fresh check and durable approval commit together. Provider execution and its retries use the existing idempotent refund record. |
| Reconciliation and manual expired-intent linking | `reconciliation.write`, case or provider evidence and independent approval where the existing workflow requires it. |
| Merchant settings | `settings.write` and a fresh check within the settings transaction. |
| Catalog, coupons and categories, inventory, fulfillment, returns, refund requests and rejection | The existing permissions and business checks apply. Each write revalidates the staff identity, version, active session, expiry, account state and permissions after locking the account row inside its transaction. Catalog import previews also bind to the originating session. |
| CSV exports | Authorize the relevant report before collecting data. Recheck the session and export permissions and write the audit row together immediately before releasing the CSV. |
| Checkout maintenance | A merchant-triggered cleanup rechecks the session before claiming each lease. A claimed lease can finish using the existing provider and idempotency controls. Signed webhooks and token-authenticated scheduled jobs use their own authorization. |

The account lock is the authorization boundary for staff transactions. A revocation that commits before authorization blocks the write or CSV release. Work already authorized under the lock can finish before revocation takes effect. Concurrent writes initiated by the same staff identity serialize at this boundary. PostgreSQL serialization failures confirmed by SQLSTATE are retried within the existing limit.

Audit entries record state changes, denied MFA or fresh verification, session revocations and sensitive approvals without credential material. Account, challenge and trusted-ingress limits apply before challenge actions. Fresh checks limit account and active session attempts. Database rate-limit failures refuse authentication. Audit records can feed a future security notification service after destination and redaction review.

## Rollout and recovery

1. Rehearse on protected fixture data. Back up production data and separately verify MFA key custody under the approved operations procedure.
2. Apply the additive schema and provision the restricted staff runtime during a maintenance window. Keep merchant traffic offline while a trusted operator activates a legitimate owner. Have the owner enroll and confirm a verified sign-in and session revocation. Activate remaining staff through separately delivered authorizations.
3. Use `node scripts/authorize-staff.cjs staff@example.test /private/operator-directory/activation.txt` with an explicitly configured database and matching generated Prisma client. The parent directory must be owner-only. The command creates an owner-only file, refuses to overwrite it, and writes the activation into the file. Deliver the code privately after identity verification and securely remove the file after use.
4. For a non-owner who lost both factors, an eligible owner verifies their identity outside SHOP, confirms the recovery operation with fresh credentials, and delivers the resulting short-lived code. For an owner, authorized infrastructure operators verify identity and record the incident approval outside SHOP before using the same operator command with `--verified-recovery`. Keep any required backup. A second operator should verify the intended target and scope before execution. The reset revokes the old factor, sessions and codes. The affected account needs its password and the replacement device.
5. Check the current owner can sign in and complete sensitive operations before reopening merchant traffic. If the application must be rolled back, keep the merchant boundary offline until an MFA-capable build is available. Preserve the MFA schema, records and keys.

TOTP does not provide phishing resistance. Provider delivery, security notifications and the human owner activation and recovery ceremony are operator-side release checks. Enrollment and recovery restrict access when the five-minute challenge expires. If a recovery transition expires after revoking the existing factor, obtain a fresh trusted activation.

## Verification

See the [Phase 8A verification ledger](TASKS.md#phase-8a-privileged-authentication) for builds, regression suites and migration checks.
