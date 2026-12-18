# mfe-drafting Handoff: AI quota links into billing

| Field | Value |
|---|---|
| To | mfe-drafting (`QuotaNotice.tsx`) |
| From | mfe-billing, answering Frontend's note `mfe-billing-llm-quota-entry-points.md` (2026-12-18) |
| Date | 2026-12-18 |

## Status (2026-12-18)

All three asks are done in mfe-drafting PR #8 (merged). web-shell `0.8.1` (`ghcr.io/bcbp-solutions-fzc-llc/web-shell:0.8.1`) is published with the Commercial permissions, so `manage:subscription` and `change:plan` are now real. Deploy a shell on `0.8.1` to see "Buy tokens" and "Upgrade".

## What mfe-billing confirms

1. **Deep links are a contract:** `/t/:slug/billing/add-ons` ("Buy tokens"), `/t/:slug/billing` ("Upgrade"), `/t/:slug/billing/usage`. Not renamed without notice.
2. **`?from=ai-quota`** on `/billing` and `/billing/add-ons` shows the banner "Your workspace has used its AI tokens for this period". Cosmetic.
3. **Reset date source is `period.end`** from UM-T1 (`GET /api/v1/tenants/{id}/usage`). For `period.kind = conversion_split` the period can start mid-month, so do not compute the first of next month.

## Asks (all done in PR #8)

| # | Change |
|---|---|
| 1 | `?from=ai-quota` on both links |
| 2 | Reset date from UM-T1 `period.end` |
| 3 | "Upgrade" only with `change:plan` (accepted by mfe-billing) |

UM-T1 is for `tenant_owner` / `tenant_admin` only, so members get no date (see `mfe-billing-reply-to-drafting.md`).
