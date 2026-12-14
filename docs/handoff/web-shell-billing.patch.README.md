# web-shell-billing.patch

Shell-side navigation and permissions for the two billing remotes (WS-COM-2, 3, 5, 6 in `web-shell-handoff.md`).
Made against a snapshot of the `web-shell` working tree that already had the `billing` remote, the `/billing/*` route,
the `BILLING_REMOTE` constant and a plain `/billing` entry in `SECTIONS`. The patch replaces that plain entry.

Apply from the `web-shell` root, then add the changelog entry (kept apart because `CHANGELOG.md` changes often):

    git apply --check /path/to/web-shell-billing.patch && git apply /path/to/web-shell-billing.patch
    # paste web-shell-billing.changelog-entry.md under "## [Unreleased]" in CHANGELOG.md

What it does
- Tenant: "Plan & Billing" menu (Plan, Usage, Seats, Add-ons, Invoices, History), shown when the user holds `read:billing`
  and the `billing` remote is served; new `billing` prop on `AppSidebar`.
- Operator: `/operator/billing/*` route mounting `billing-operator`, and a "Billing" menu (Shortfalls, Reconciliation,
  Price book, Certifications, Reports) beside "Operator"; local operator manifest and `allowedOrigins` list :5011.
- Permissions: six billing rights by role (admin reads; owner also changes), subtracted from `ADMIN_PERMISSIONS`.
- Tests: sidebar (two), operator mount (one), permissions (one new, one updated), dev-platform manifest (updated).

Checked: the full web-shell suite (544 tests), `tsc` and eslint pass with the patch on the snapshot, and the new tests
fail without it. `git apply --check` passes on the working tree as of this writing. Not checked: a real browser, or
the patch on top of later edits to the same files. Resolve any conflict in favour of the gating in `billingLink()`.
