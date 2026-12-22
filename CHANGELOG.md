# Changelog

All notable changes are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning aligned with SemVer. `package.json` `version` matches the latest tag without the `v`.

## [Unreleased]

### Changed - 2026-12-21 - CI gate jobs for the required check names

- The branch ruleset requires `Build image (cache)`, `Trivy CVE scan` and `Smoke tests`, which only mfe-admin's single-image pipeline produces; here the matrix reports `... (tenant)` and `... (operator)`, so those three checks stayed "Expected" forever. Three small gate jobs now carry the required names and pass only when both matrix jobs passed. They can go when the ruleset lists the matrix names.

### Added - 2026-12-21 - Logs and traces through the platform SDK

- Structured logs (API faults, purchase outcome, operator writes, a rejected provider URL) and two spans (`billing.purchase.activation`, `billing.operator.write`) go out through `frontend-sdk/logging` and `/tracing`, behind the same telemetry ports as the metrics. Attributes are bounded; no ids, routes or URLs. Listed in `docs/observability/metrics.md`.
- The architecture test fails on `console.*`, the OpenTelemetry API, beacons and global error hooks, and on reaching the SDK's telemetry subpaths from anywhere but `shared/infrastructure/telemetry`.

### Changed - 2026-12-21 - Use the platform SDK's formatters

- Dates, numbers and amounts are formatted with the SDK's `formatDate`, `formatNumber` and `formatMoney` (through `useFormat` in `shared/presentation/format.ts`), not `Intl` or `toLocale*String`; the domain's own currency formatter is gone. Output is the same in English; a locale change now reaches every figure the way the shell's does.
- The architecture test fails on a reimplementation of what the SDK provides (display formatting, a second i18n library, `fetch`, a role table, online state, sanitising). ADR 0009 lists what was compared with the SDK and why the rest stays (error mapping, the hosted-URL allow-list, idempotency keys, polling).

### Changed - 2026-12-21 - Frontend Architecture Constitution

- Presentation no longer touches browser storage or `window.location`. Metrics and session storage are ports in `src/shared/application` (`telemetry`, `sessionStore`) with SDK implementations in `src/shared/infrastructure`, wired once in each remote's `App`; `PlanPage` and the route guard use the router's hooks. Behaviour, routes and the `./App` contracts are unchanged.
- The architecture test now enforces the constitution's layer rules (no SDK storage, metrics, tracing, logging, http, auth or config in presentation; no React, router, SDK or browser API in application and domain; only the two `App`s wire the implementations).
- `docs/architecture/constitution-assessment.md` (assessment, violations, target diagram, folder plan, dependency cleanup, roadmap) and ADRs 0002 to 0008, including the approved deviations (no Zustand, rstest instead of Vitest, the SDK's i18n, the shell's master CSS until `platform-design-system` exists). The use-case layer is the open item (roadmap phase 2).

### Added - 2026-12-21 - Metrics under the Enterprise Platform Observability Standard

- Both remotes record Tier 3, service-specific metrics through the SDK's `/metrics`: `billing_billing_*` (tenant) and `billing_operator_*` (operator). `purchases_total` and `purchase_activation_duration_seconds` (the spec's 60 s target), and the operator's `writes_total` by action and outcome. No tenant, user or purchase id and no route is a label. API calls are not counted here: the SDK's HTTP client records `platform_web_http_client_*` (Tier 1) for every call by route and remote, so a second counter would duplicate it; a failed call is logged. The registry has no `billing` domain metric and a remote may not emit `platform_*`, so there is no Tier 1 or 2 use.
- `docs/observability/metrics.md`: inventory, tier rationale, recording rules, alert and SLO proposals, runbook and the rules for changing a metric. CI (`test/unit/metrics`) checks namespace, suffixes, required and prohibited labels, label vocabulary, SDK acceptance and that the inventory matches the code. LLD section 18 points there. No earlier metric was ever emitted, so there is nothing to migrate.

### Changed - 2026-12-18 - the shell's master CSS, and cards side by side

- The local theme files and the daisyUI plugin are gone: tokens and component classes come from web-shell's master CSS (deploy the shell first). `tailwind.config.js` is the same file in every app.
- Plan, Usage, Seats, Invoices and Add-ons put their paired cards side by side from `lg` up (subscription and limits, tokens and API requests, payment method and billing contact, packs and purchases).
- Limit and usage bars use the Tenders gradient (amber near the limit, red over it); cards use the All tenders shadow.
- Cancel subscription, Reduce seats and Edit contact take their colours from the shell variables (`--shell-danger-bg`, `--shell-info-bg`).

### Changed - 2026-12-21 - AI quota banner

- The `?from=ai-quota` banner now says why AI generation stopped, shows the reset date from `period.end` (UM-T1, never computed here) and the token meter from `resources.llm_tokens`, and offers Buy tokens and Upgrade to a user who may `manage:subscription` (owner, admin); anyone else is told to ask the workspace owner or an admin. It also appears on `/billing/usage` now, not only `/billing` and `/billing/add-ons`.
- Tests: the banner with and without the parameter, on all three pages, for owner, admin and member, and with usage unreadable; the three deep links as a contract; the banner in the axe browser spec.

### Added - 2026-12-18 - AI quota entry points

- `?from=ai-quota` on `/billing` and `/billing/add-ons` shows a one-line context banner (`AiQuotaBanner`). The deep links `/billing`, `/billing/add-ons` and `/billing/usage` are a contract with mfe-drafting (LLD §5.3), as is `period.end` of UM-T1 as the reset-date source.
- Hand-off notes for web-shell and mfe-drafting, and the reply to mfe-drafting (`docs/handoff/`).

### Changed - 2026-12-18 - dependencies

- `@bcbp-solutions-fzc-llc/*` and the SDK peer dependency 1.0.0-alpha.12; React 19.3.1, react-router-dom 7.18.8, `@tanstack/react-query` 5.108.8, Playwright 1.66.1, `@testing-library/jest-dom` 8.0.0, TypeScript native 7.1.x and the other direct dependencies to latest. The SDK's `ApiClient` now requires `stream`, which both lazy clients forward.

### Changed - 2026-12-15

- Dependencies: `github/codeql-action/upload-sarif` 4.39.6, `actions/setup-node` 7.2.0 and the `node:26-bookworm` base image digest `b355f0c` (replaces Dependabot PRs #3, #4, #5).

### Added - 2026-12-14 - every kind of test, and a local compose stack

- `test/unit/architecture/rules.test.ts` (source-tree rules), `test/e2e/` (real apps over HTTP to the mock), `test/smoke/` (a served remote: container, manifest integrity, chunks, 404 rules, headers), `test/browser/` (Playwright + axe-core, Chromium and WebKit), and `test/contract/mock-vs-swagger.test.ts`.
- `docker-compose.yml`: core (mock API, tenant and operator remotes), `auth` (two Keycloaks) and `services` (real service dependencies, unverified) profiles.
- CI: a `browser` job gating the push to GHCR.
- Mock data: the local mock's tenant routes now serve the eight tenants of the operator mock, each with its own plan, seats, usage, invoices, history and payment methods (`dev/mock-commercial/tenants.mjs`), instead of one tenant for every id; state is per tenant. `test/contract/mock-tenants.test.ts` covers them.
- Local gateway: Envoy (`dev/gateway/envoy.yaml`, generated by `scripts/gen-gateway-config.mjs` from the pinned Swagger files; `npm run gateway:gen|gateway:check`, checked in CI and by `test/contract/gateway-config.test.ts`). It routes each browser-facing operation to its owning service, discards the client's `x-tenant-id`, `x-user-id` and `x-tenant-roles` and sets them as the real services require (the path tenant on tenant and per-tenant operator routes, the nil UUID on platform operator routes, `platform_operator` in the roles on operator routes), and answers 404 for `/internal/` and `/webhooks/`. `docker-compose.yml` `services` profile also gains the Usage & Metering service and Billing's real environment.
- Mock: cancel, resume, plan change and preview, scheduled seat reduction, billing-contact update, checkout, reactivate, setup and payment sessions and invoice download.

### Fixed - 2026-12-14

- The image answered `/` with nginx's "Welcome to nginx!" page; a remote has no document, so it is now a 404 (Dockerfile removes the base page; `smoke-tests.sh` checks it).
- Hard-coded English in the Entitlements "flags" label, the reconciliation delta line, "over threshold" and the "no amount" label now use the message catalogue.
- WCAG contrast: the limit-meter warning line, the price-book note and inactive operator tenant tabs. The operator tenant nav is a plain `<nav>` (it had `role="tablist"` over links, which fails axe).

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
