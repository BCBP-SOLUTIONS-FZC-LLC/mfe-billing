# Changelog

All notable changes are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning aligned with SemVer. `package.json` `version` matches the latest tag without the `v`.

## [Unreleased]

### Changed - 2026-12-14 - CI pipeline modelled on mfe-operator's

- `ci.yml` is now the parallel flow: reusable `validate-test.yml` and `validate-quality.yml`, then image build (Hadolint, buildx cache per image), Trivy, smoke tests, a PR summary comment and, on `main`, push to GHCR with provenance, SBOM and a verified Cosign signature. The image jobs run as a matrix over `tenant` and `operator`. `release.yml` calls the same two validate workflows.
- Added a bundle budget (`npm run budget`, `.github/scripts/bundle-budget.mjs`) per remote, about 20% over today's sizes, and `npm run test:coverage` (`test:ci` is now that plus the coverage gate).
- Package installs use `GITHUB_TOKEN`, as mfe-admin does; `CI_REPO_READ_TOKEN` is for checkout only (it gave a 403 on the private packages).
- Added issue templates and a fuller pull request template.
- Added OWASP Dependency-Check (`validate-dependencies.yml`, `.github/scripts/dependency-check.sh`, `config/dependency-check-suppressions.xml`), as in mfe-workflow-designer: `package-lock.json` production dependencies, failing at CVSS 7.0, needs the `NVD_API_KEY` secret. It gates the PR summary, the push to GHCR and the release build.

### Added - 2026-12-14 - first build of both remotes

- `billing` (tenant) and `billing-operator` remotes from one codebase (`BUILD_TARGET=tenant|operator`), with a bundle-isolation check.
- Tenant: plan, usage, seats, add-ons, invoices, history, start subscription, plan change, cancel/resume, return from the payment provider, purchase tracker.
- Operator: per-tenant subscription, invoices, entitlements, add-ons, usage; shortfalls, reconciliation, price book, certifications, reports.
- Pinned Swagger contracts and generated types; unit, contract and integration tests; Dockerfile per target; CI.
