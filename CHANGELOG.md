# Changelog

All notable changes are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning aligned with SemVer. `package.json` `version` matches the latest tag without the `v`.

## [Unreleased]

### Added - 2026-12-14 - first build of both remotes

- `billing` (tenant) and `billing-operator` remotes from one codebase (`BUILD_TARGET=tenant|operator`), with a bundle-isolation check.
- Tenant: plan, usage, seats, add-ons, invoices, history, start subscription, plan change, cancel/resume, return from the payment provider, purchase tracker.
- Operator: per-tenant subscription, invoices, entitlements, add-ons, usage; shortfalls, reconciliation, price book, certifications, reports.
- Pinned Swagger contracts and generated types; unit, contract and integration tests; Dockerfile per target; CI.
