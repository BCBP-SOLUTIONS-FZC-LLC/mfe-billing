# web-shell Handoff: billing permissions for the AI quota links

| Field | Value |
|---|---|
| To | web-shell |
| From | mfe-billing (relaying Frontend's note `mfe-billing-llm-quota-entry-points.md`, 2026-12-18) |
| Date | 2026-12-18 |
| Spec | Commercial spec §4.5; `llm-product-screen-spec.md` v0.4 LLM-UX-12, §5.6 |

## Status (2026-12-18): done; deploy web-shell 0.8.1

The billing permissions and `BILLING_ENTRY` are in web-shell `main` (#129, #130). They were missing in `v0.7.1`, first released in `v0.8.0`, and `ghcr.io/bcbp-solutions-fzc-llc/web-shell:0.8.1` is published and is the version to deploy.

| Permission | Roles |
|---|---|
| `read:billing`, `download:invoices`, `manage:subscription` | `tenant_admin`, `tenant_owner` |
| `change:plan`, `cancel:subscription`, `manage:payment-method` | `tenant_owner` |
| `BILLING_ENTRY` = `{ action: 'read', resource: 'billing' }` | export used by nav |

## Why it mattered

Every mfe-billing route guard hid its page for every role, and mfe-drafting's `QuotaNotice` hid "Buy tokens" and "Upgrade", so an Owner who ran out of AI tokens was only told to ask an admin.

## Done when

- [ ] (in a web-shell `0.8.1` shell) an Owner and an Admin both pass `read:billing`; only the Owner passes `change:plan`
- [ ] `useHasPermission('manage', 'subscription')` is true for Admin and Owner
