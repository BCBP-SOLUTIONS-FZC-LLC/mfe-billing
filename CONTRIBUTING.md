# Contributing

This is the Commercial (billing) UI for the BCBP platform: two Module Federation remotes, `billing` for tenants and `billing-operator` for platform operators, built from one repository and mounted by [`web-shell`](https://github.com/BCBP-SOLUTIONS-FZC-LLC/web-shell). This guide covers development setup, how to extend the app, test requirements and the pull request process.

What the code is and why: [ARCHITECTURE.md](./ARCHITECTURE.md). Requirements, screens and rules: the LLD ([`docs/lld/mfe-billing-lld.md`](docs/lld/mfe-billing-lld.md)) and the product spec. What the shell must do for these remotes to work: [`docs/handoff/web-shell-handoff.md`](docs/handoff/web-shell-handoff.md). Releases and the runtime contract: [VERSIONING.md](./VERSIONING.md).

## Prerequisites

- Node.js 22 or later (`engines`); CI and the image builder use Node 26
- npm
- A GitHub token with `read:packages`, SSO-authorised for the organisation, exported as `NODE_AUTH_TOKEN`
- Docker, only to build or smoke-test the images

`@bcbp-solutions-fzc-llc/frontend-sdk`, `webpack-preset` and `eslint-plugin` are private packages on GitHub Packages. `.npmrc` maps the scope to `https://npm.pkg.github.com` and reads the token from `NODE_AUTH_TOKEN`. The three packages must be on **one exact version**, never newer than web-shell's.

## Development setup

```bash
git clone https://github.com/BCBP-SOLUTIONS-FZC-LLC/mfe-billing
cd mfe-billing
gh auth refresh -s read:packages
export NODE_AUTH_TOKEN=$(gh auth token)
npm ci
npm run typecheck         # tsc over src/ and test/
npm run lint              # ESLint with the platform rules and this repo's restrictions
npm run arch-lint         # layer and build-isolation rules (.dependency-cruiser.cjs)
npm test                  # unit, contract and integration tests
npm run build             # both remotes, then the bundle-isolation check
npm run contracts:check   # the pinned Swagger files are intact
```

The app is not a standalone site. To see it you run a remote and point a shell at it:

```bash
npm run dev:tenant        # billing on http://localhost:5010/remoteEntry.js
npm run dev:operator      # billing-operator on http://localhost:5011/remoteEntry.js
npm run dev:mock          # a stand-in for the tenant routes of the three services, on :8090
```

In web-shell, add `billing` (and, for `DEV_OPERATOR=1`, `billing-operator`) to `config/remotes.local.json` / `config/remotes.operator.local.json` with those entries and `ownerDomain: "billing"`. Until the shell has the routes from the handoff document, there is nothing to mount the remotes at; the integration tests render the pages directly instead.

`dev/mock-commercial` is a development aid, not a contract. Its faults (`x-mock-fault: token-packs-off | not-metered | no-entitlements | preview-stale | timeout | server-error | past-due | cancelled | read-only`) are listed in its README. Operator routes are not mocked.

`docker compose up -d` starts the mock API and both remotes from `dist/` (`npm run build` first); `--profile auth` adds the two Keycloaks and `--profile services` the real services behind an Envoy gateway on :8100 (`dev/gateway/envoy.yaml`, generated from the Swagger files: `npm run gateway:gen`; the header of `docker-compose.yml` says what is and is not verified).

Local ports: `billing` **5010**, `billing-operator` **5011**, mock services **8090**, shell **5001**. The images listen on **8080**.

## Project layout

```
src/
  shared/      both builds: domain/ (pure), infrastructure/api/, lib/, presentation/components/, styles/
  tenant/      the `billing` remote: App.tsx, app/, domain/, application/, infrastructure/api/, presentation/, locales/
  operator/    the `billing-operator` remote: the same layers (no application/ yet)
contracts/     pinned swagger.json for Billing, Entitlements, Usage & Metering
scripts/       gen-api-types.mjs, contracts.mjs
config/        remote-manifest-entry.mjs, runtime.local.json
dev/           mock-commercial/
test/          unit/ (incl. architecture/), contract/, integration/, e2e/, smoke/, browser/, fixtures/
docs/          lld/, prompts/, handoff/, adr/, runbooks/
.github/       workflows/ (ci, release, changelog-check), scripts/
```

`src/tenant`, `src/operator` and `src/shared` have one rule between them: **tenant and operator never import each other, and shared imports neither.** The full layer map is in ARCHITECTURE.md. `npm run build` runs `tsc` before `rsbuild build`; `strict`, `noUnusedLocals` and `noUnusedParameters` are on.

## Extending the app

### Adding a tenant page or route

1. Add the page in `src/tenant/presentation/pages/`, and the route in `src/tenant/app/routes.tsx` **inside a `Guard`** that names its permission and its route template (`/t/:slug/billing/<path>`), so telemetry groups by template.
2. Load each independent section with its own query and wrap it in the shared `Section`, so one failing service never blanks the page.
3. Add the sidebar link in web-shell (`docs/handoff/web-shell-handoff.md` §3.2). A new public path is a contract change: update `VERSIONING.md`.
4. Add an integration test that renders the page over mocked HTTP.

### Adding an endpoint call

1. Make sure the route is in the pinned Swagger. If the service changed, re-pin first (below).
2. Add the method to the port (`src/tenant/application/ports.ts`) and implement it in `src/tenant/infrastructure/api/adapters.ts` (operator: `src/operator/infrastructure/api/ops.ts`). Use a **route template** with `:id`, never a built URL. A tenant adapter takes no tenant id: it closes over `tenantId()`.
3. Tag the method with the spec's route ID in a comment (`/** B-P20 */`).
4. Map the response in `mappers.ts` at the edge: camelCase, tolerant of unknown values, and drop anything that must not travel (a `client_secret`, free-text the UI must not show).
5. Add the method to `test/contract/adapters.test.ts` (URL shape, tenant id, idempotency key) and to the mapper tests.

`/internal/*` and `/webhooks/*` are never called from a browser; the generator leaves them out and the bundle scan rejects them.

### Adding a write that spends or changes money

1. Take an `IdempotencyKey` argument in the port and pass it as `key`. Create the key in the dialog with `useRef(intentKeys())` and `keys.current.for(<fingerprint of the user's input>)`: the same input reuses it, a changed input gets a new one, and `reset()` starts a new intent.
2. Run it through `useCommand`, which tracks busy, error and **unknown outcome**. An unknown outcome (timeout, network error, plain `5xx`) says the result could not be confirmed and re-reads; it never says "failed" or "nothing was charged". Mutations are never retried automatically.
3. If it ends at a provider page, redirect only with `redirectToProvider(toHostedUrl(url))`; if the URL is refused, show an error and stay.
4. If the result is not instantly true, show it through `PurchaseTracker` and a poll plan (below). **Paid is not in force** until activation passes.
5. Gate the control with `canAct(subscription, action, readOnly)`. Never invent an action from the plan or the role.

### Adding a purchase kind or an activation rule

1. Add its terminal check to `activationDone` in `src/tenant/domain/rules.ts` (a pure function) and a case in `test/unit/rules.test.ts`.
2. Add its poll plan to `src/shared/domain/pollPlans.ts` (poll intervals are data, with a test) rather than a literal in a component.
3. Keep `trackerState` (`src/shared/domain/purchase.ts`) the only state machine; extend its table test. A confirmed purchase must never reach a state that offers to pay.

### Adding an operator write

1. Add the method to `createOps` with a required key, under `/v1/operator/`.
2. Open it through `ActionButton` / `ActionDialog`, never a bare button and a `fetch`: they enforce the reason (10–1000 characters), the typed confirmation, the draft that survives a step-up, one key per input and "Try again" after an unknown outcome.
3. If it moves money or touches a provider, add its action id to `STEP_UP_ACTIONS` in `src/operator/domain/rules.ts`.
4. Platform-wide actions pass `platform`; per-tenant actions render inside `TenantShell`, which disables writes when the tenant cannot be identified.
5. Operator code must not use the tenant session hooks. ESLint fails the build if it does.

### Adding a domain rule, type or error

1. Put it in `domain/` (`src/shared/domain` if both builds need it). No React, no npm package, no other layer: `domain-pure` and `domain-no-layers` fail otherwise.
2. An error carries a **code**, never user-facing text. If a service spells a code differently, add it to the alias table in `src/shared/domain/errors.ts`; never branch on which service answered.
3. Unit-test it in `test/unit/`. Every domain file must stay above 90% coverage on its own.

### Adding or changing user-facing text

1. Every word is a key in a catalogue: `src/tenant/locales/en.json`, `src/operator/locales/en.json` (operator copy), or `src/shared/infrastructure/configuration/locales/common.json` (used by both). A key the operator build uses from the tenant catalogue is copied into `src/operator/locales/tenantShared.json`.
2. Components call `useMsg()` and `t('key')`. Never write a word in a component, and never show an error's own `message` or `detail`: add `errors.<CODE>` (and `errors.<CODE>.<reason>` when the code has reasons) and let `errorMessage` choose.
3. `test/unit/catalogue.test.ts` fails on a literal `t('key')` that no catalogue defines, and on an empty message.
4. Money, dates and numbers are formatted with the locale from `useLocale()` and the currency's minor-unit digits. Never compute money in the browser.

### Changing a service contract

1. Copy the new Swagger files over the pinned ones and run `npm run contracts:pin`. **Read the diff before pinning.**
2. Run `npm run gen:api` and commit the regenerated types in `src/shared/infrastructure/api/generated/`. CI regenerates and fails on a diff.
3. Fix what no longer type-checks in the mappers and adapters, extend the tests, and add a CHANGELOG entry. A change the deployed services must already satisfy is a MINOR bump (VERSIONING.md).

### Adding a feature that depends on a switch or a missing snapshot

Treat absence as a value, not an error: `404 ROUTE_NOT_FOUND` on a feature-switched route means "off", `404 TENANT_NOT_METERED` is zero usage, `404` on entitlements is "limits are being set up". A query function must never return `undefined` (TanStack Query rejects it): return `null` and convert it in `select`.

### Adding a dependency

Prefer none. No HTTP library (the SDK `ApiClient` is the client), no Stripe or other card package, no global store. The platform packages are bumped by hand, all three together and in step with web-shell (Dependabot ignores them).

### Upgrading the platform SDK

Change all three `@bcbp-solutions-fzc-llc/*` packages to one exact version, run the full suite and both builds, and update `VERSIONING.md`'s compatibility table, ARCHITECTURE.md and the CHANGELOG. Names this app relies on (`useIsOperator`, `useStepUp`, `useBeforeAuthRedirect`, `createTestPlatform`, `mockApi`, `mockProblem`) must still exist; if the SDK moves one, fix the call site rather than adding a local copy.

## Testing requirements

| Layer | Location | Notes |
|---|---|---|
| Unit | `test/unit/` | Pure code: money, hosted URLs, idempotency, the tracker table, poll plans and `startPolling` with a fake clock, rules, error mapping, operator rules, catalogues |
| Contract | `test/contract/` | Every adapter's URL shape, tenant id and idempotency key against a recording client; mapper tolerance and what mappers drop |
| Integration | `test/integration/` | Real pages and dialogs with the **real adapters** over `mockApi`; read-only, feature-off, unknown outcome, activation |
| End to end | `test/e2e/` | The real tenant and operator apps (router, adapters, SDK client) over **real HTTP** to the local mock (`test/fixtures/mockServer.ts` starts `dev/mock-commercial` on a free port): every page, buy seats to "in force", cancel and resume, a plan change, a contact edit, faults, read-only, the operator shortfall resolve |
| Architecture | `test/unit/architecture/rules.test.ts` | Reads `src/`: no card data, identity headers, raw storage, console, innerHTML or eval; remotes never name each other's routes; message catalogue has no missing or unused key; no hard-coded words in JSX |
| Smoke | `test/smoke/` | `npm run test:smoke` against a served remote (`SMOKE_BASE_URL`, `SMOKE_TARGET=tenant\|operator`): the container, manifest integrity, hashed chunks, 404 rules, headers. Run it against the **images**, not a `dist/` mount (the mount has source maps) |
| Browser | `test/browser/` | Playwright + axe-core (WCAG 2.1 A/AA) against the harness builds and the mock: every page in light and dark, 360 px, faults, buy seats, deep routes, remote isolation. `npm run test:browser` (Chromium and WebKit run in CI; Firefox is defined but did not launch where it was written) |

```bash
npm test                              # everything
npm run test:unit | test:contract | test:integration | test:e2e
npm run test:browser                  # Playwright + axe (npm run test:browser:install once)
SMOKE_BASE_URL=http://127.0.0.1:18080 SMOKE_TARGET=tenant npm run test:smoke   # after `docker run -p 127.0.0.1:18080:8080 <image>`
npx rstest run test/unit/rules.test.ts
npx rstest run test/integration/tenant-pages.test.tsx -t "stale"
```

### Tests that protect the contract

Change these only when the contract changes on purpose, and update ARCHITECTURE.md and VERSIONING.md in the same pull request.

- **`test/contract/adapters.test.ts`**: every tenant URL starts `/v1/tenants/:id/` with the session tenant and never an operator, `/internal/` or `/webhooks/` route; every operator URL starts `/v1/operator/`; every route the spec marks "key required" sends the key.
- **`test/contract/mock-vs-swagger.test.ts`**: every browser-facing operation in the pinned Swagger files is answered by the mock, or listed there as knowingly unmocked.
- **`test/unit/architecture/rules.test.ts`**: the source-tree rules above.
- **`test/unit/tracker.test.ts`**: the purchase state table, including that a confirmed purchase never offers to pay in any state.
- **`test/unit/hosted.test.ts`**: the redirect allow-list (http, `javascript:`, userinfo tricks, lookalike hosts, ports).
- **`test/unit/rules.test.ts`**: actions only from `actions_available`; read-only disables all but Reactivate; activation per purchase kind.
- **`test/contract/mappers.test.ts`**: `client_secret` never reaches state; unknown values degrade instead of throwing.
- **`test/integration/operator-dialog.test.tsx`**: the reason, one key per input, no automatic resend, "Try again" reuses the key.
- **`test/unit/catalogue.test.ts`**: every message key exists.

### Test-environment notes

- Create the platform **before** the mock: `startPlatform()` (SDK `createTestPlatform`) undoes any `mockApi`. `test/setup.ts` starts a default platform before each test; a test that needs other options (read-only, other roles) calls `startPlatform({...})` first, then `mockApi(...)`.
- `mockApi` handlers are synchronous and return a `Response`. To check a request body, keep `req.clone()` and read it after the action.
- The DOM environment's `fetch` shim drops SDK-set request headers, so assert the `Idempotency-Key` header at the SDK-client boundary (contract tests), not on the wire.
- happy-dom does no layout: colour contrast and anything visual belong to the browser suite.

### Coverage gate

`npm run test:ci` runs the suite with coverage and then `.github/scripts/coverage-gate.mjs`: **95%** for statements, branches, functions and lines overall, and every file under a `domain/` folder above **90%** on all four (it is pure logic, so it should sit near 100%).

**It passes today and CI enforces it** (`npm run test:ci` in CI and in the release workflow): 98.6% statements, 95.5% branches. The branch margin is only about half a point, so a new untested branch can fail the build. Do not lower the threshold to make it pass. New code is expected to arrive with its tests, and a pull request that adds untested code in `domain/`, an adapter or a dialog will be sent back. The largest holes are listed in ARCHITECTURE.md ("Known gaps").

## Lint and typecheck

`npm run lint` runs ESLint with typescript-eslint, the React hooks rules and `@bcbp-solutions-fzc-llc/eslint-plugin`'s recommended rules: SDK imports through public subpaths only, no identity headers, no raw browser storage, no unsafe HTML, API route templates. Beyond those, this repo restricts:

- the tenant session hooks (`useSessionContext`, `useReadOnly`, `useFeatureFlag`, `useSwitchWorkspace`, `useRefreshSessionContext`) in `src/operator` and `src/shared`;
- `<iframe>`, and `window.location.assign` outside `src/shared/lib/hostedRedirect.ts`;
- `@stripe/*` packages.

`npm run arch-lint` runs dependency-cruiser over `src/` with `.dependency-cruiser.cjs` (rules and their reasons are in ARCHITECTURE.md). A new folder needs no entry: the rules are by path. Fix a failure by injecting a service from `app/`, never by widening a rule. `react-hooks/set-state-in-effect` and `react-hooks/refs` are errors: derive state during render or initialise it with `useState(() => …)`.

## Guardrails and forbidden patterns

- **No card data.** Never add a field, script, iframe or package that handles a card number, and never navigate to a URL that has not passed `toHostedUrl`.
- **No client money maths.** Money is `{ amountMinor, currency }` from integers. Sums, taxes, proration and refunds are the server's.
- **One key per intent.** Never generate an idempotency key inside a retry loop, and never resend a write on your own after an unknown outcome.
- **Actions come from the server.** Never show a control because the plan or role "usually" allows it.
- **Never say "paid" before it is in force**, and never offer to pay again while a purchase is confirmed or pending.
- **Never show a service's own text.** Codes and catalogue keys only.
- **Never put a `client_secret`, token or key in state, the query cache, a log, telemetry or a URL.**
- **Tenant and operator stay apart.** Never import across builds; never call `/v1/operator/*` from the tenant build or `/v1/tenants/*` from the operator build.
- Call the services only through the SDK's `ApiClient` with route templates. Never build a URL from user input, never call `/internal/*` or `/webhooks/*`, never set identity headers.
- No props to or from the shell: the remotes take none.
- A query function never returns `undefined` (return `null` and `select`).
- Leave `.env` files and `NODE_AUTH_TOKEN` out of commits. The image takes the token as the BuildKit secret `npm_token` only.
- Keep Dockerfile `FROM` lines digest-pinned and save `.github/scripts/`, `Dockerfile` and `nginx/` with LF endings.
- Never edit `web-shell`, `mfe-admin`, `mfe-operator` or `platform-reactcommon` from this repository; change them in their own pull requests (the handoff document lists what is needed).
- Do not hand-edit `src/shared/infrastructure/api/generated/` or the pinned `contracts/`.

## Documentation update checklist

| What changed | Documents to update |
|---|---|
| A route, or a path the shell links to | `VERSIONING.md` contract list, `docs/handoff/web-shell-handoff.md` (§3.1, §3.2, §3.6), LLD §4 |
| A permission the app checks | `VERSIONING.md`, handoff §3.3, ARCHITECTURE.md (Gating) |
| A new purchase kind, poll plan or activation rule | ARCHITECTURE.md (purchase flow), LLD §12, the tests named above |
| An operator write or a step-up action | ARCHITECTURE.md (operator write flow), LLD §9 |
| A pinned contract | `CHANGELOG.md`, regenerated types, mapper tests; `VERSIONING.md` if the deployed services must already satisfy it |
| A layer or import rule | `.dependency-cruiser.cjs` or `eslint.config.js`, ARCHITECTURE.md (the rules table), this guide |
| An image, nginx or Dockerfile change | `nginx/`, `Dockerfile`, `.github/scripts/smoke-tests.sh`, ARCHITECTURE.md (Deployment), `docs/runbooks/remote-load-failure.md` |
| SDK version | `package.json` (all three, exact), `VERSIONING.md` compatibility table, ARCHITECTURE.md header, `CHANGELOG.md` |
| A diagram | The Mermaid block in ARCHITECTURE.md |
| Release, tag or signing behaviour | `VERSIONING.md` and `.github/workflows/release.yml` |
| Anything a user, the shell or a deployer can notice | `CHANGELOG.md` under `[Unreleased]`, in a section typed and dated with its topic (`### Added - 2026-12-14 - topic`) |

## Branch naming

- `feat/<short-topic>`: new capability
- `fix/<short-topic>`: bug fix
- `docs/<short-topic>`: documentation only
- `chore/<short-topic>`: dependencies, tooling, CI, refactors with no behaviour change
- `test/<short-topic>`: tests only

Base new branches on the latest `main`.

## Pull request checklist

Pull requests are squash-merged into `main`, as in the other platform repositories (confirm the repository's branch rules when they are set). `.github/pull_request_template.md` is the checklist GitHub shows; the items, grouped:

- [ ] `npm run typecheck`, `npm run lint` and `npm run arch-lint` pass
- [ ] `npm run test:ci` passes (tests plus the 95% coverage gate), and the change comes with its tests
- [ ] `npm run build` passes: both remotes and the bundle-isolation check
- [ ] `npm run contracts:check` passes; if a contract changed, `contracts:pin` was run after reading the diff and the generated types are committed
- [ ] No card data, no client money maths, actions only from `actions_available`, no key generated inside a retry loop
- [ ] No hard-coded user-facing text; no fix that widens a lint or arch-lint rule
- [ ] No debug logs, commented-out code, secrets or `.env` values; no `client_secret`, token or key in state or logs
- [ ] `CHANGELOG.md` `[Unreleased]` updated when the pull request touches `src/`, `contracts/`, `package.json`, `package-lock.json`, `Dockerfile`, `nginx/`, `rsbuild.config.ts` or `config/` (`changelog-check.yml` fails the pull request otherwise)
- [ ] Documentation checklist reviewed; diagrams still match the code
- [ ] A change visible to the shell (a route, a permission, the manifest entry) is called out in the PR description so web-shell's owners can follow
- [ ] A change that is visible in the browser was tried in a shell, or the description says it was not

`CODEOWNERS` requests review from `@BCBP-SOLUTIONS-FZC-LLC/mfe-billing` (the team slug is an assumption until the organisation creates it). Workflow files, the `Dockerfile`, `nginx/`, `contracts/` and the isolation rules are called out there as well.

## Commit style

Use a short imperative subject and say why:

```
Reuse the idempotency key when the user retries a seat purchase

A timeout left the outcome unknown; a new key on "Try again" could
have charged twice.
```

Reference the LLD section, the ADR or the invariant when it explains the change:

```
Keep the activation read out of the shared request cache (LLD §12.2)

A poll answered from a request that began before the payment reported
the old limit and kept the tracker on "activating".
```

A one-line subject is enough when the reason is obvious.

## Deployment

Releases go through GitHub Actions; the steps and the runtime contract are in [VERSIONING.md](./VERSIONING.md).

**On a pull request or push to `main`:** `ci.yml` runs the same parallel flow as mfe-operator's, once per image (`tenant`, `operator`) where a job builds an image:

| Job | What it checks |
|---|---|
| Validate / Test (`validate-test.yml`) | pinned contracts and generated types, tests with the coverage gate (95% overall, 90% per domain file), typecheck and the build of both remotes with the bundle-isolation scan, and the bundle budget (`npm run budget`) |
| Validate / Quality (`validate-quality.yml`) | lint, arch-lint, no HTML-escaped operators or CRLF in workflow files, digest-pinned Dockerfile bases, `.dockerignore`, `npm audit` for production dependencies |
| Validate / Dependencies (`validate-dependencies.yml`) | OWASP Dependency-Check on `package-lock.json` (production dependencies), failing at CVSS 7.0 or higher. It needs the organisation secret `NVD_API_KEY`; without it the job fails by design. A finding is suppressed only in `config/dependency-check-suppressions.xml`, one CVE at a time, with the reason, an owner and an expiry |
| Build image | Hadolint, then the image build into the cache |
| Trivy | CRITICAL/HIGH/UNKNOWN CVEs fail the job; SARIF to the Security tab; a CycloneDX SBOM artifact |
| Smoke tests | image size, headers, the 404 rule, no source maps, and no operator code in the tenant image or tenant routes in the operator image |
| PR summary | one status comment on the pull request |
| Push image → GHCR | on `main` only, after all of the above (including the OWASP check): pushes `ghcr.io/bcbp-solutions-fzc-llc/mfe-billing-<tenant\|operator>` with provenance and SBOM, signs it with Cosign (keyless) and verifies the signature |

The `browser` job (Playwright + axe in Chromium and WebKit) gates the push job. Package installs use the workflow's `GITHUB_TOKEN`, so the repository needs read access on each `@bcbp-solutions-fzc-llc` package (Package settings → Manage Actions access); `CI_REPO_READ_TOKEN`, when set, is used for checkout only.

**On a `vX.Y.Z` or `vX.Y.Z-*` tag:** `release.yml` runs the same three validate workflows, requires a matching `## [X.Y.Z]` changelog section, packs both bundles, then builds, scans (Trivy), generates an SBOM and provenance, signs (Cosign) and only then tags each image, and opens one GitHub Release with both manifest entries. The Git tag keeps the `v`; the image tags are `X.Y.Z`, `X.Y`, `X`, and `latest` for a stable release.

Tagging does not deploy. Each remote's manifest entry goes into the environment's manifest after the shell with the matching routes is deployed (handoff §4). Call out a new runtime-config flag (for example `billing.hostedAllowList`), an SDK bump or an nginx change in the pull request so whoever rolls the image updates that environment.
