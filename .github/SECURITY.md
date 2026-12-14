# Security Policy

## Supported versions

| Version | Supported |
|---------|-----------|
| latest minor of the current major | Active |

Older versions are not patched. Deploy the latest release of both images (`mfe-billing-tenant`, `mfe-billing-operator`).

## Reporting a vulnerability

**Do not open a public GitHub issue for security vulnerabilities.** Report it privately to the platform security contact (the address in the platform's security policy; `mfe-admin/.github/SECURITY.md` names it today). Subject: `[mfe-billing] Security vulnerability`.

Include the affected component, steps to reproduce and the impact. Areas this repository is most concerned with:

- **Card data:** this UI must never see, store or log it. Payment is a full-page redirect to an allow-listed provider host. Anything that makes the page handle a card number, or navigate to a URL that is not allow-listed, is a vulnerability.
- **Tenant / operator isolation:** operator code or routes reaching the tenant bundle or origin, or a tenant page calling `/v1/operator/*`.
- **Idempotency and money:** anything that can charge or refund twice, or show "paid" before the entitlement is in force.
- **Secrets in the bundle:** a `client_secret`, token or key in a build, log or telemetry event.
