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
