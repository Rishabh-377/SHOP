# Security policy

## Report a vulnerability

Use GitHub's [private vulnerability reporting form](https://github.com/Rishabh-377/SHOP/security/advisories/new) when it is available. If the form is unavailable, use a private contact method listed on the [maintainer's profile](https://github.com/Rishabh-377) to ask for a secure reporting channel. Keep vulnerability details, credentials and customer information out of public issues, pull requests and screenshots.

Include the affected commit or version, the affected feature, expected and observed behavior, impact, and enough information to reproduce safely using a local synthetic fixture. Redact credential values, customer records and private URLs. If you believe a credential was exposed, identify its type and already-public location so the maintainer can revoke it.

Please allow time for coordinated disclosure. The maintainer will triage against current `main`, confirm impact, and coordinate any fix and advisory privately. SHOP currently offers no supported production release, response-time commitment or bounty. Test against your own local checkout and synthetic data. Hosted services, payment providers and other people's accounts require separate authorization.

## Prevent accidental disclosures

Keep operational credentials and databases in ignored local configuration or an approved secret store. Use synthetic accounts and fixture credentials in tests. Review screenshots, recordings, exports and logs before committing or attaching them. Run `python3 scripts/check-repository-exposure.py` after staging to check the Git index for common credential patterns and sensitive files. CI runs the same check.

If exposure occurs, contact the maintainer privately, stop use of the affected credential, and revoke and replace it through the issuing provider. Removing a file in a follow-up commit leaves earlier copies accessible.
