# mfe-billing — Low-Level Design

## Tender Management SaaS Platform — Commercial Remotes (`billing` tenant build, `billing-operator` operator build)

| | |
|---|---|
| Repository | `xpertpms/mfe-billing` (empty at the time of writing; this LLD defines its first commit) |
| Status | **Draft design for review** |
| Version | `0.1`, 14 December 2026 |
| Hosts | `web-shell` tenant deployment (`/t/:slug/billing/*`, remote `billing`) and operator deployment (`/operator/billing/*`, remote `billing-operator`) |
| Owner domain | `commercial` |
| Built from | *Commercial Product and Screen Specification v0.2* (13 Dec 2026, "the spec"); swag Swagger 2.0 of `commercial-billing-service` (48 operations, 75 definitions), `commercial-entitlements-service` (25 operations, 20 definitions), `commercial-usage-metering-service` (10 operations, 32 definitions); `mfe-operator` LLD v0.1 and `mfe-admin` for repo conventions |
| Platform SDK | `@bcbp-solutions-fzc-llc/frontend-sdk`, `webpack-preset`, `eslint-plugin` `1.0.0-alpha.11` (the first version with operator support; never newer than the shell's) |
| Runtime | React 19, React Router 7, TanStack Query 5, Tailwind 4 + daisyUI 5, Rsbuild 2, rstest, nginx on 8080 (same toolchain as `mfe-admin`) |
| Screens | Tenant F1, F1a–c, F2, F3, F3a–b, F4, F4a–c, F5, F6, F7 · Operator O6–O15 |

### Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 14 Dec 2026 | First draft from spec v0.2 and the three Swagger files |

### Contents

1. Overview and how to read this document
2. Scope and boundaries
3. Architecture and source layout
4. Build, two remotes from one codebase
5. Runtime contract with the shell
6. Platform SDK usage
7. Backend contract (generated types, adapters, ports)
8. Domain model and rules
9. Application layer (queries, commands, trackers)
10. Presentation: routes, pages, shared components
11. Screen designs (call order, states)
12. Purchase, activation and return flows
13. Server state, polling and caching
14. Error handling
15. Authorization, gating and step-up
16. Security
17. UI, accessibility and i18n
18. Observability
19. Configuration, local development and release
20. Testing
21. Delivery plan
22. Open items, assumptions, risks

---

## 1. Overview and how to read this document

### 1.1 Purpose

`mfe-billing` is the Commercial UI of the platform. It shows a tenant what it **bought** (Billing), what it **may use** (Entitlements), what it has **used** (Usage & Metering) and what it **owes** (Billing + Stripe), and gives platform operators the Commercial console. This LLD fixes the structure, contracts, algorithms and tests the team builds from. Product behaviour, copy and rules are in the spec; this document does **not** repeat them but references them as `spec §x` and `COM-UX-n`. Where the two differ, the spec wins on behaviour, this LLD wins on structure.

### 1.2 Confidence marks

| Mark | Meaning |
|---|---|
| **[S]** | Taken from the Swagger files (machine-checked; types are generated from them) |
| **[P]** | Taken from the spec only (not in Swagger: behaviour, copy, gateway or IAM contracts) |
| **[D]** | A design decision of this LLD; open to review |
| **[?]** | Depends on an open question (spec §14 `COM-FE-Q*`, or §22 here) |

### 1.3 Sources and what was not read

Read: the spec; the three Swagger JSON files; `mfe-operator` LLD (layout conventions); `mfe-admin` `package.json` and tree. **Not read:** service source code, Billing's AsyncAPI, `web-shell` source (the shell contract is taken from the spec §4), the SDK source. Every SDK API named in §6 is taken from the `mfe-operator` LLD §5 and must be re-verified against `1.0.0-alpha.11` before the C0 phase closes (risk R-2).

### 1.4 Swagger observations that affect the design

| # | Observation | Consequence |
|---|---|---|
| SW-1 | Billing's Swagger has **no `operationId`** and no tags on any operation; summaries start with the spec's IDs (`B-P1 — …`) | Generated clients cannot be named from `operationId`. Types are generated from `definitions`; **endpoint functions are hand-written** and each carries its spec ID in a comment and test name (§7.2) |
| SW-2 | Billing paths are relative to `basePath /api/v1`; Entitlements and Usage paths already include `/api/v1/…` | The generator normalises both to the SDK template form `/v1/…` (§7.1) |
| SW-3 | The Entitlements spec describes the effective set's `limits` as a free `object` and `addon_eligibility` as `object` | Hand-written zod-free narrow types in `domain/` (§8.1); a contract test pins the shape |
| SW-4 | All errors in Billing are `default → http.ProblemResponse` (`errorCode`, `validationErrors`, `traceId`, `tenantId`, `timestamp`); Entitlements uses `ProblemDetails` with a per-field `code` | One `ProblemMapper` (§14) |
| SW-5 | Swagger `Money` is `{amount_minor:int, currency:string}` | `domain/Money` (§8.2) |
| SW-6 | Enum fields (`status`, `kind`, `direction`, `activation`, …) are plain `string` in Swagger | Closed unions are declared by hand in `domain/` with an `unknown` fallback so a new server value degrades, not crashes (rule D-5) |
| SW-7 | Billing exposes routes the browser must never call: `/internal/*` (B-I1, B-I2) and `/webhooks/{provider}` (B-W1); the same for Entitlements and Usage `/api/v1/internal/*` | The generator **excludes** these paths; an ESLint rule and a contract test fail the build if an adapter template contains `/internal/` or `/webhooks/` (§20.4) |

---

## 2. Scope and boundaries

### 2.1 In scope

* Tenant remote `billing`: F1 Plan and limits (+ F1a change plan, F1b start subscription, F1c cancel/resume), F2 Usage, F3 Seats (+ F3a buy, F3b scheduled reduction), F4 Invoices and payment (+ F4a card, F4b contact, F4c reactivate), F5 Token add-ons, F6 History, F7 Return from provider.
* Operator remote `billing-operator`: O6 Subscription, O7 Invoices and credits, O8 Entitlements, O9 Token add-ons, O10 Usage, O11 Shortfalls, O12 Reconciliation, O13 Price book and token packs, O14 Provider certifications, O15 Reports and sync health.
* Shared domain (money, limits, status, errors) and shared components (spec §7).
* The `UpgradePrompt` and `problemMessage` helpers destined for the SDK (spec §7.13–7.14) — built here first as `shared-candidates/`, handed to the SDK team.

### 2.2 Out of scope

| Item | Owner |
|---|---|
| Shell changes WS-COM-1…13 (routes, sidebar, banners, manifests, CSP, return-URL forwarding) | web-shell team |
| `mfe-admin` seat hand-off change (`UPGRADE_PATH` → `/billing/seats?buy=<n>`), `mfe-operator` Commercial link | admin / operator owners |
| Card entry, Stripe.js, 3-D Secure in page (COM-FE-Q2 recommends none) | — (never) |
| Member invitation, SSO, flag overrides, plan grants | IAM / `mfe-admin` / `mfe-operator` |
| Backends, gateway routes | Commercial services, platform-edge |

### 2.3 Hard constraints (from the spec)

1. No card data, ever; every payment step is a full-page redirect to a URL from a Billing response (COM-UX-2).
2. The server decides actions (`actions_available`, B-P19 `eligible`) (COM-UX-1).
3. Tenant bundle never contains operator code, and calls only `/v1/tenants/:id/…` with `:id = session.tenantId`; operator bundle calls only `/v1/operator/…` (spec §4.4).
4. No client-side money arithmetic beyond formatting (COM-UX-6).
5. Paid ≠ in force (COM-UX-5).

---

## 3. Architecture and source layout

Layers per the platform Frontend Architecture Constitution: `presentation → application → domain`; `infrastructure` implements domain ports; `app` is the composition root. Enforced by `.dependency-cruiser.cjs` in "allowed" mode (as `mfe-admin`/`web-shell`).

```
mfe-billing/
├── package.json, rsbuild.config.ts, rstest.config.ts, tsconfig.json, eslint.config.js
├── builds/
│   ├── tenant.ts                  entry config: name=billing, port 5010, exposes ./App → src/tenant/App.tsx
│   └── operator.ts                entry config: name=billing-operator, port 5011, exposes ./App → src/operator/App.tsx
├── contracts/                     pinned copies of the three swagger.json (+ lock file with source commit)
├── scripts/
│   ├── gen-api-types.mjs          swagger → src/shared/infrastructure/api/generated/*.d.ts
│   └── contracts.mjs              check | pin (as mfe-admin)
├── src/
│   ├── shared/                    used by both builds
│   │   ├── domain/
│   │   │   ├── money.ts           Money, formatMoney, minor-digit table
│   │   │   ├── limits.ts          LimitKey, LimitValue, meterState, activation rules
│   │   │   ├── status.ts          BillingStatus, IamStatus, vocab mapping (spec §2.3)
│   │   │   ├── purchase.ts        PurchaseStatus, ClientAction, tracker state machine
│   │   │   ├── errors.ts          error-code catalogue + normaliser (3 services → 1 vocabulary)
│   │   │   ├── idempotency.ts     intent-scoped key factory
│   │   │   └── ports/             MoneyFormatter, Clock, SessionStorePort
│   │   ├── infrastructure/
│   │   │   ├── api/generated/     (generated, committed, never hand-edited)
│   │   │   ├── api/problem.ts     ProblemError → AppError mapper
│   │   │   ├── api/client.ts      createApiClient wrapper (mfe name injected)
│   │   │   ├── hostedRedirect.ts  allow-list check + location.assign
│   │   │   └── configuration/     runtime config reader, locales/en.json
│   │   ├── presentation/components/  Money, LimitMeter, PlanBadge, StatusChip, PreviewConfirm,
│   │   │                             PurchaseTracker, HostedRedirect, ProblemPanel, ReasonDialog,
│   │   │                             ConflictDialog, CsvDownload, DataTable
│   │   └── lib/                   useDraft, usePolling, formatting helpers
│   ├── tenant/
│   │   ├── App.tsx                federation expose (default export, no props)
│   │   ├── app/                   routes, providers, composition.ts, TenantGate, per-page boundary
│   │   ├── domain/                entities (Subscription, Entitlements, Usage, SeatUsage, …), rules, ports
│   │   ├── application/           queries/, commands/, trackers/
│   │   ├── infrastructure/api/    *.http.ts adapters (billing, entitlements, usage, iam), mappers
│   │   └── presentation/pages/    PlanPage, UsagePage, SeatsPage, AddOnsPage, InvoicesPage, HistoryPage,
│   │                              dialogs/ (ChangePlan, StartSubscription, CancelResume, BuySeats,
│   │                              ScheduleReduction, UpdateCard, EditContact, Reactivate), ReturnHandler
│   └── operator/
│       ├── App.tsx
│       ├── app/                   routes, providers, composition.ts, OperatorGate
│       ├── domain/                entities, rules (reason, step-up policy), ports
│       ├── application/           queries/, commands/ (every write goes through useGuardedMutation)
│       ├── infrastructure/api/    *.http.ts adapters, mappers
│       └── presentation/pages/    tenant/{Subscription,Invoices,Entitlements,AddOns,Usage}Page,
│                                  ShortfallsPage, ReconciliationPage, PriceBookPage,
│                                  CertificationsPage, ReportsPage
└── test/ unit, integration, contract, browser, a11y
```

**Rule:** `src/tenant/**` must not import `src/operator/**` and vice versa; `src/shared/**` imports neither. Dependency-cruiser enforces all three. Because the bundle graph for each build starts at its own `App.tsx`, operator code cannot enter the tenant artefact (verified by the bundle check in §4.3).

**State management [D].** TanStack Query for server state (bundled, not shared). No Zustand/Redux: there is no cross-screen client state. Ephemeral flow state (a dialog's idempotency key, tracker progress) lives in component state or the `PurchaseTracker` machine.

---

## 4. Build, two remotes from one codebase

### 4.1 Targets

| | `billing` | `billing-operator` |
|---|---|---|
| Rsbuild env | `BUILD_TARGET=tenant` | `BUILD_TARGET=operator` |
| Federation `name` | `billing` | `billing-operator` |
| Container global | `window.__platform_mfe_billing` | `window.__platform_mfe_billing_operator` |
| Exposes | `./App` → `src/tenant/App.tsx` | `./App` → `src/operator/App.tsx` |
| Output | `dist/tenant/` | `dist/operator/` |
| Dev port | 5010 | 5011 |
| Image | `mfe-billing-tenant` | `mfe-billing-operator` (separate image, separate Helm release — the tenant origin must not serve operator assets) |
| Manifest entry | `{ entry, version, ownerDomain: "commercial", integrity: "sha384-…" }` generated by `config/remote-manifest-entry.mjs` per target |

Shared modules: React, React DOM, `@opentelemetry/api` and every SDK subpath are `import: false` singletons; `react-router-dom` and TanStack Query are bundled.

### 4.2 Scripts

```
npm run dev:tenant | dev:operator        rsbuild dev (BUILD_TARGET)
npm run build:tenant | build:operator    tsc && rsbuild build && manifest-entry
npm run build                            both
npm run gen:api                          regenerate src/shared/infrastructure/api/generated
npm run contracts:check | contracts:pin  compare/pin swagger copies in contracts/
npm run test | test:unit | test:integration | test:contract | test:browser | test:a11y | test:ci
npm run lint | arch-lint | budget
```

### 4.3 Bundle isolation check (`.github/scripts/bundle-isolation.mjs`) [D]

After both builds, a script scans the emitted JS: the tenant artefact must contain none of the strings `/v1/operator/`, `billing-operator`, `ReasonDialog`; the operator artefact must contain none of `/v1/tenants/`, `useSessionContext`. Failure fails CI. This backs the spec's "tenant origin never serves operator code" rule with a mechanical test rather than a convention.

---

## 5. Runtime contract with the shell

### 5.1 What each build does and does not do

| Item | `billing` | `billing-operator` |
|---|---|---|
| Props | none | none |
| Session | `useSessionContext()` → `tenantId`, `slug`, `roles`, `plan`, `featureFlags`, `readOnly`; `useRefreshSessionContext()` | **Forbidden:** `useSessionContext`, `useReadOnly`, `useFeatureFlag`, `useSwitchWorkspace` (ESLint `no-restricted-imports` in `src/operator` and in `src/shared`) |
| Permission hints | `useHasPermission(action, resource)` using the six tenant permissions (spec §4.5) | `useIsOperator()`, `read:platform`, `manage:platform` |
| API templates | all begin `/v1/tenants/:id/` where `:id` is **always** `session.tenantId` (injected by the adapter factory, never a page argument) | all begin `/v1/operator/` |
| Router | `BrowserRouter` basename supplied by the shell via `useRouteTemplate('/t/:slug/billing')` — the remote uses `MemoryRouter`-free relative routes under `/billing` [D: mirror `mfe-admin`'s router setup] | basename `/operator/billing` |
| Frame | the shell draws the frame; the remote reads `--shell-header-height`, `--shell-sidebar-width`, `--shell-notices-height` | draws its own frame only when `html[data-shell-frame="operator"]` is absent (standalone) |
| Error boundary | `MFEErrorBoundary mfe="billing"` **per page**, `resetKeys={[pathname]}` | `mfe="billing-operator"` |
| Navigation out | SDK `navigate('admin', …)` for E4 and members; `navigate('billing', …)` is the inbound hand-off | `navigate('operator', '/operator/tenants/:id/flags')` |

### 5.2 Rules that follow

1. **Tenant id injection [D].** Each tenant adapter is built by `makeTenantAdapters(client, tenantId)` in `composition.ts`; every method closes over `tenantId`. No adapter method accepts a tenant id parameter, so a page cannot call another tenant's path. A unit test walks all adapters with a spy client and asserts every URL starts `/v1/tenants/<sessionTenantId>/`.
2. **Operator tenant id is a parameter** (route param), but validated as a UUID before use, and the page refuses to render writes when the tenant header could not be resolved (spec §5.10).
3. **Identity headers are never sent**; the SDK refuses them anyway.
4. **QueryClient per mount**, created in `App.tsx`, cleared on unmount.
5. **No Commercial data in `localStorage`.** `sessionStorage` (via SDK `storage('billing', { area: 'session' })`) only for: pending purchase id across a provider redirect; operator run/certification ids (spec §8.3).

### 5.3 Routes

Defined once in `src/{tenant,operator}/app/routes.tsx` from the tables in spec §4.3. Route guard components (`RequirePermission`) hide a route's content if the UI permission is absent (hint only; the server is authoritative) and render a "not available to your role" panel rather than redirecting. Unknown routes → `NotFoundPage` inside the remote.

| Tenant route | Page | Guard |
|---|---|---|
| `/billing` | `PlanPage` (+ `?change=<plan>` opens ChangePlanDialog; `?checkout|payment_method|reactivation=` → `ReturnHandler`) | `read:billing` |
| `/billing/upgrade` | `StartSubscriptionPage` | `change:plan`, trial only |
| `/billing/usage` | `UsagePage` | `read:billing` |
| `/billing/seats` | `SeatsPage` (+ `?buy=<n>` opens BuySeatsDialog) | `read:billing` / `manage:subscription` for buy |
| `/billing/add-ons` | `AddOnsPage` | `read:billing` / buy `manage:subscription` |
| `/billing/invoices` | `InvoicesPage` (`#payment`, `#reactivate` anchors) | `download:invoices` |
| `/billing/history` | `HistoryPage` | `read:billing` |

Operator routes are as spec §4.3; every tenant page reads `?slug=`.

**Deep-link contract with mfe-drafting (AI quota).** `/t/:slug/billing/add-ons` ("Buy tokens"), `/t/:slug/billing` ("Upgrade") and `/t/:slug/billing/usage` are linked from mfe-drafting's `QuotaNotice` on `429 QUOTA_EXHAUSTED`. Renaming or moving them is a breaking change for mfe-drafting. `/billing` and `/billing/add-ons` accept `?from=ai-quota` and show a one-line banner ("Your workspace has used its AI tokens for this period"); cosmetic, no API change.

**Reset date source.** The token meter reads `period.end` from UM-T1 (`GET /api/v1/tenants/{id}/usage`); for `period.kind = conversion_split` the page shows "since upgrade {start}" instead of a reset date. Consumers must read `period.end` rather than computing the first of next month UTC.

---

## 6. Platform SDK usage

| Concern | SDK API (to be verified against alpha.11, R-2) |
|---|---|
| API client | `createApiClient({ mfe: 'billing' \| 'billing-operator' })` built once in `composition.ts`; route templates with `:id` params; base `/api` |
| Errors | `isProblemError`, `ProblemError.errorCode / extensions / traceId / retryAfterSeconds`, `TimeoutError`, `NetworkError`, `gatewayDenyCode`, `problemMessage` |
| Permissions | `useHasPermission`, `<Can>`, `useIsOperator` |
| Session | `useSessionContext`, `useRefreshSessionContext` (tenant only) |
| Step-up (operator) | `useStepUp`, `useBeforeAuthRedirect` |
| Navigation | `navigate(remote, path)` |
| Storage | `storage('billing', { area: 'session' })` |
| i18n | `registerNamespace('billing', …)`, `useT('billing')`, `formatDate`, `formatNumber` |
| Telemetry | `getLogger({ mfe })`, `getServiceMeter({ mfe })` |
| Tests | `createTestPlatform`, `mockApi`, `mockProblem`, `renderMetricInventory` |

`ApiClient` behaviour the design depends on (as documented in the `mfe-operator` LLD):

| Behaviour | Consequence |
|---|---|
| GET/PUT/DELETE retry ×2 on network error, timeout, 429, 502–504 | TanStack Query `retry: false`; **a PUT/DELETE to an operator route may therefore be sent three times** — safe because every operator write carries an Idempotency-Key (Billing/Usage) or is upsert/version-checked (Entitlements) |
| POST/PATCH not retried | Purchases are never silently resent; "Try again" is an explicit user action reusing the key (COM-UX-4) |
| Identical concurrent GETs are shared | Post-write re-reads pass `dedupe: false` |
| 401 → one refresh + resend | No 401 handling in the remote |
| Extra problem members land in `error.extensions` | `record_version`, `purchase_id`, `seats_in_use`, `blockers`, `trial_cap`, `ineligible_reason`, … read from there |

---

## 7. Backend contract

### 7.1 Type generation [D]

`scripts/gen-api-types.mjs` reads the pinned `contracts/*/swagger.json`, drops paths matching `/internal/` or `/webhooks/` (SW-7), prefixes Billing paths with `/v1`, rewrites `/api/v1/` to `/v1/`, and emits TypeScript declarations from `definitions` only (via `openapi-typescript` after a Swagger 2 → OpenAPI 3 conversion). Output is committed; `contracts:check` fails CI when the live service copy differs from the pin (the same mechanism as `mfe-admin`).

### 7.2 Adapters

One adapter per service per build; each method is a thin typed call plus a mapper. Naming: `<service>.<verb><Thing>` with the spec ID in a doc comment (`/** B-P7 */`) — grep-able from the spec.

**Tenant adapters (`src/tenant/infrastructure/api/`)**

| Adapter | Methods → spec ID [S] |
|---|---|
| `billing.http.ts` | `getSubscription` B-P1 · `startCheckout` B-P2 · `previewPlanChange` B-P3 · `changePlan` B-P4 · `cancelPlanChange` B-P5 · `previewSeats` B-P6 · `buySeats` B-P7 · `getSeatPurchase` B-P8 · `listSeatPurchases` B-P9 · `scheduleReduction` B-P10 · `cancelReduction` B-P11 · `cancelSubscription` B-P12 · `resumeSubscription` B-P13 · `reactivate` B-P14 · `listPaymentMethods` B-P15 · `createCardSetupSession` B-P16 · `listInvoices` B-P17 · `getTokenPacks` B-P19 · `buyTokenAddon` B-P20 · `getAddonPurchase` B-P21 · `listAddonPurchases` B-P22 · `createAddonPaymentSession` B-P23 · `listHistory` B-P24 · `getBillingContact` B-P25 · `updateBillingContact` B-P26 |
| `entitlements.http.ts` | `getEffectiveSet` ENT-T1 |
| `usage.http.ts` | `getUsage` UM-T1 |
| `iam.http.ts` | `getTenant` P-1 · `getSeatUsage` P-27 (not in the three Swagger files; shapes from the spec — `[P]`, pinned by a hand-written contract fixture until IAM's Swagger is added to `contracts/`, R-4) |

B-P18 (302 download) is **not wrapped** in Phase 1 (COM-FE-Q10): the UI opens `hosted_invoice_url` in a new tab.

**Operator adapters (`src/operator/infrastructure/api/`)**

| Adapter | Methods → spec ID [S] |
|---|---|
| `billingOps.http.ts` | `createConversionStub` B-O1 · `createAdjustment` B-O2 · `createRefund` B-O3 · `listInvoices` B-O4 · `startReconciliation` B-O5 · `getReconciliationRun` B-O6 · `getSubscription` B-O7 · `reverseConversion` B-O8 · `sagaAction` B-O9 · `setCollectionPause` B-O10 · `addPlanPrice` B-O11 · `upsertTokenPack` B-O12 · `replayWebhookEvent` B-O13 · `submitCertification` B-O14 · `revokeCertification` B-O15 · `disposeHeldInvoice` B-O16 · `reviewCertification` B-O17 · `setTrialAddonCap` B-O18 · `downloadTrialAddonReport` B-O19 (text/csv) |
| `entitlementsOps.http.ts` | effective set · overrides list/get/set/delete/history · trial-profile get/assign/purge · trial-overrides list/set/delete · addons list/grant/remove/drawdowns/shortfalls · shortfalls list (all) · shortfall resolve (PATCH + `If-Match`) · plans list/refresh |
| `usageOps.http.ts` | `getTenantMonth` UM-O1 · `startRecon` UM-O2 · `getRecon` UM-O3 · `createCorrection` UM-O4 · `forceLimitSync` UM-O5 · `getTrialReport` UM-O6 (JSON or CSV) · `getSyncDrift` UM-O7 |
| `directory.http.ts` | IAM O-8 `GET /v1/operator/tenants?q=` (header resolution; match on `id`) |

### 7.3 Ports (domain)

Domain defines ports in terms of domain entities; adapters map DTOs to entities (`mappers.ts`), so Swagger churn is absorbed in one file per service.

```ts
// tenant/domain/ports.ts (excerpt)
interface SubscriptionPort {
  get(): Promise<Subscription>;
  startCheckout(i: CheckoutInput, key: IdempotencyKey): Promise<CheckoutSession>;
  previewPlanChange(target: PlanCode): Promise<PlanChangePreview>;
  changePlan(i: PlanChangeInput, key: IdempotencyKey): Promise<PlanChangeOutcome>;
  // …
}
interface PurchasePort {                      // seats + add-ons behind one shape for PurchaseTracker
  get(kind: 'seats'|'addon', id: string): Promise<Purchase>;
}
interface EntitlementsPort { get(opts?: {dedupe?: boolean}): Promise<EffectiveSet> }
interface UsagePort        { get(): Promise<Usage> }
interface SeatUsagePort    { get(): Promise<SeatUsage> }
```

### 7.4 Contract rules

1. **Money** is always `Money`; the mapper rejects a non-integer `amount_minor`.
2. **Idempotency-Key** is a required parameter (type `IdempotencyKey`, a branded string) on every method the spec lists as `req`; the adapter sets the header. Operator methods all require it (including Entitlements, which ignores it, for uniformity).
3. **Replay**: `200`, `201`, `202` are all success; `Idempotent-Replayed: true` is surfaced in the result meta, not as an error.
4. **Cursor lists** map to `Page<T> = { items: T[]; nextCursor?: string }` and use `useInfiniteQuery`.
5. **Unknown enum values** map to `{ kind: 'unknown', raw }` and render a neutral label (D-5).
6. **Case-insensitive error codes** (`errorCode`, legacy `code`, `error`) are normalised in `problem.ts`.

---

## 8. Domain model and rules

### 8.1 Entities (tenant)

```ts
type BillingStatus = 'none'|'incomplete'|'active'|'past_due'|'cancelled'|'ended'|Unknown;
type PlanCode = 'starter'|'pro'|'enterprise'|(string & {});

interface Subscription {
  id?: string; status: BillingStatus; trial: boolean; plan?: PlanCode; interval?: 'month'|'year';
  licensedSeats?: number; unitPrice?: Money; scheduledUnitPrice?: ScheduledPrice;
  currentPeriodStart?: Date; currentPeriodEnd?: Date; autoRenew: boolean; cancelledAt?: Date;
  renewalEstimate?: { seats: number; amount: Money };
  pendingPlanChange?: PlanChangeView; scheduledReduction?: ScheduleView;
  openPurchases: Purchase[]; collectionPaused: boolean; provider?: 'stripe'|'manual'|string;
  origin?: string; pastDueSince?: Date;
  actions: ReadonlySet<Action>;             // actions_available
  callerPermissions: ReadonlySet<string>;
  recordVersion: number;                    // for cancel/resume/plan-change bodies
}
type Action = 'start_subscription'|'change_plan'|'buy_seats'|'schedule_reduction'|'buy_token_addon'
            | 'cancel'|'resume'|'reactivate'|'update_payment_method'|'view_invoices'|'edit_billing_contact';

interface EffectiveSet {
  planCode: PlanCode; state: string /* never shown to tenants */; version: number;
  limits: Record<LimitKey, { value: number|null; addonBalance?: number }>;
  featureFlags: ReadonlySet<string>; modelTier: 'basic'|'standard'|'premium'|Unknown;
  customBranding: string; trialProfile?: 'trial_specific'|'reduced_plan'|'full_plan'|'custom';
  addonEligibility: { llmTokens?: boolean; apiRequests?: boolean };
}
type LimitKey = 'llm_token_quota_monthly'|'api_request_budget_monthly'|'api_rate_limit_rps'
              | 'workflow_template_limit'|'tender_limit';

interface Usage {                            // UM-T1
  period: { start: Date; end: Date; kind: 'monthly'|'conversion_split' };
  tokens: TokenMeter; api: ApiMeter; modelTier: string;
  freshness: { asOf: Date; ingestLagSeconds: number };
}
interface TokenMeter { used: number; limit: number|null; remaining: number|null;
  status: 'ok'|'warning'|'exceeded'|'unlimited'; planQuota: {used:number;limit:number|null};
  addon: { used:number; capacity:number; balanceRemaining:number };      // settled_this_period dropped by mapper
  activation: { active: boolean; entitlementVersion: number; activeVersion: number } }
```

Operator entities mirror B-O7 (`OperatorSubscription`: sagas, purchases, schedules, disputes, ledger, account), ENT overrides/add-ons/shortfalls/trial assignments, UM month bodies and drift rows — one file per aggregate in `src/operator/domain/entities/`.

### 8.2 Money (`shared/domain/money.ts`)

```ts
interface Money { readonly amountMinor: number; readonly currency: string }   // integer minor units, ISO 4217
const MINOR_DIGITS: Record<string, number> = { USD: 2, AED: 2, /* extend from Intl */ };
function minorDigits(cur: string) { return MINOR_DIGITS[cur] ?? new Intl.NumberFormat('en', {style:'currency', currency:cur}).resolvedOptions().maximumFractionDigits; }
function formatMoney(m: Money, locale: string) { return new Intl.NumberFormat(locale,{style:'currency',currency:m.currency}).format(m.amountMinor / 10 ** minorDigits(m.currency)); }
```

The only arithmetic anywhere is this division for display. Property test: `formatMoney` never receives a float; `Money` construction throws on non-integers. "Total = price × quantity" in F5 is display-only; the confirm button uses B-P20's `amount`.

### 8.3 Rules (pure, `domain/rules/`)

| Function | Rule | Spec |
|---|---|---|
| `canAct(sub, action, readOnly)` | `action ∈ sub.actions` AND NOT (`readOnly` AND action ≠ `reactivate`) | COM-UX-1, 12 |
| `addonGate(catalog, isOwner, sub)` | trial → `catalog.eligible` + message from `ineligible_reason`; paid → `buy_token_addon ∈ actions` AND `catalog.eligible`; `404 ROUTE_NOT_FOUND` → `'off'` | §5.6 |
| `meterState(used, limit)` | `limit===null` → `unlimited`; ≥100 % `exceeded`; ≥80 % `warning`; else `ok` (display fallback only; server `status` wins when present) | COM-UX-7 |
| `limitBase(limit)` | `value − (addonBalance ?? 0)` for tokens; `null` stays `null` | §2.2 |
| `activationDone(kind, before, now)` | seats: `licensedSeats ≥ seatsAfter`; add-on: `activation.active && limit > L0`; upgrade: `status==='active' && plan===target && ent.version > v0` | §2.5 |
| `minSeats(seatUsage)` | `max(active + pending, 1)` | §5.2 |
| `buySeatsPrefill(seatUsage, licensed)` | `max(active + pending + 1 − licensed, 1)` | §5.4 |
| `planDirection(a, b)` | rank `starter < pro < enterprise`; unknown → ask server (B-P3 `direction`) | §5.3 |
| `trialLayout(sub)` | `status==='none' && trial` | §5.1 |
| `cancellationLabel(reason)` | fixed mapping; `operator_reversal` and unknown → "Your subscription ended"; never reveals `TenantReactivated.reason` | COM-UX-13 |
| `isHostedUrl(url, allow)` | `https:` and host ∈ allow-list | COM-UX-2 |
| `unlimitedLabel` | `null` → "Unlimited" (never ∞ or %) | COM-UX-7 |

Operator rules (`operator/domain/rules`): `validReason(s)` (10–1000 chars, trimmed), `requiresStepUp(action)` (money and provider actions), `refundCategories(invoiceKind)` (add-on invoices: `billing_error|duplicate_charge|fraud`), `canReverse(saga)` (`confirmed` and `converted_at ≤ 7 d`), `limitOverrideValid(key, v)` (`null` not for `api_rate_limit_rps`; `0 < v ≤ 2^53−1`).

### 8.4 Idempotency keys (`domain/idempotency.ts`)

```ts
function useIntentKey(deps: unknown[]): { key: IdempotencyKey; rotate(): void }
```

A UUID is created when a dialog mounts and **regenerated only when the dialog's input changes** (deps) or the user starts again. Retries (network error, `REQUEST_IN_PROGRESS` after `Retry-After`) reuse it. Unit tests pin: same input → same key across re-renders; changed input → new key; `IDEMPOTENCY_KEY_REUSED` is treated as a client defect (logged, new key).

### 8.5 Status vocabulary (`domain/status.ts`)

`displayStatus(billing: BillingStatus, iam: IamStatus, autoRenew)` produces the chip: `active+autoRenew=false` → "Ends on {date}"; `none+trial` → "Trial"; `past_due` → "Payment issue"; `cancelled` → "Cancelled (read-only)". Entitlements `state` has **no** path to a tenant component (the tenant `EffectiveSet` mapper drops it; the operator mapper keeps it as "Entitlement state").

---

## 9. Application layer

### 9.1 Queries (TanStack Query hooks, one file each)

| Hook | Port | Key | staleTime | Notes |
|---|---|---|---|---|
| `useSubscription` | B-P1 | `['subscription', tenantId]` | 0 | refetch on focus; invalidated by every billing mutation |
| `useEntitlements` | ENT-T1 | `['entitlements', tenantId]` | 60 s | `404 NOT_FOUND` → `setting-up` state, retry every 10 s ×6 |
| `useUsage` | UM-T1 | `['usage', tenantId]` | 30 s | `404 TENANT_NOT_METERED` → zero usage object (not an error) |
| `useSeatUsage` | P-27 | `['seatUsage', tenantId]` | 0 | polled only while a seat purchase activates |
| `useTenant` | P-1 | `['tenant', tenantId]` | 60 s | trial end |
| `usePaymentMethods` | B-P15 | `['paymentMethods', tenantId]` | 5 min | no background refetch (live Stripe call) |
| `useInvoices(filters)` | B-P17 | `['invoices', tenantId, filters]` | 60 s | infinite, 20/page, filters in URL |
| `useTokenPacks` | B-P19 | `['tokenPacks', tenantId]` | 60 s | `404 ROUTE_NOT_FOUND` → `{state:'off'}` |
| `useSeatPurchases`, `useAddonPurchases`, `useHistory` | B-P9, B-P22, B-P24 | per list | 60 s | infinite |
| `useBillingContact` | B-P25 | `['contact', tenantId]` | 60 s | carries `recordVersion` |

Operator queries use `['op', …]` keys (spec §8.3), `staleTime: 0`, and write-through `setQueryData` from write responses where one is returned.

### 9.2 Commands

A command = validate (domain rule) → call port with the intent key → map outcome → invalidate/refresh. Tenant commands: `startCheckout`, `previewPlanChange`, `changePlan`, `cancelPlanChange`, `previewSeats`, `buySeats`, `scheduleReduction`, `cancelReduction`, `cancelSubscription`, `resumeSubscription`, `reactivate`, `createCardSetupSession`, `updateBillingContact`, `buyTokenAddon`, `createAddonPaymentSession`. Each returns a discriminated outcome so pages never inspect HTTP:

```ts
type PurchaseOutcome =
  | { kind: 'confirmed'; purchase: Purchase }
  | { kind: 'pending'; purchase: Purchase }                    // pending_payment → tracker
  | { kind: 'redirect'; url: HostedUrl; resume?: ResumeToken } // after B-P23/B-P16/B-P14/B-P2
  | { kind: 'needs_hosted_payment'; purchase: Purchase }       // requires_action
  | { kind: 'unsupported_3ds' }                                // COM-FE-Q2 fallback
  | { kind: 'declined'; reason: string }
  | { kind: 'unknown_outcome' };                               // timeout/5xx — §14.4
```

Post-success side-effects are in the command, not the page: plan change/conversion/reactivation call `useRefreshSessionContext()` then refetch ENT-T1 until `version` rises.

### 9.3 `useGuardedMutation` (operator) [D]

Wraps every operator write: (1) validates reason; (2) if `requiresStepUp(action)` and MFA age > `operatorMfaFreshnessSeconds` (default 900, from runtime config; COM-FE-Q13) → save the dialog draft (`useDraft`, session storage), `useStepUp()`, restore, and require the user to press Save again; (3) sends with the dialog's Idempotency-Key; (4) on `2xx` replaces cached data and toasts; (5) on `409` re-reads with `dedupe:false` and opens `ConflictDialog`, **never** resends; (6) on timeout/network/5xx re-reads and shows the current state, offering one explicit "Try again" with the same key (spec §5.11).

---

## 10. Presentation

### 10.1 Shared components (spec §7)

| Component | Props (essential) | Notes |
|---|---|---|
| `Money` | `value: Money`, `deferred?` | locale from SDK; renders "—" for undefined |
| `LimitMeter` | `used`, `limit\|null`, `status`, `split?` | `role="meter"` with `aria-valuenow/max` and a text alternative; 80/100 % ticks; "Unlimited" word when `null` |
| `PlanBadge`, `StatusChip` | `plan`, `status`, `autoRenew`, `endsOn` | text + shape, never colour alone |
| `PurchaseTracker` | `kind`, `purchaseId`, `onDone` | state machine §12.1 |
| `PreviewConfirm` | `loadPreview`, `confirmLabel(amount)`, `onConfirm(previewId, key)` | countdown from `expires_at`; auto-refresh on `PREVIEW_STALE/EXPIRED`, re-focus Confirm and announce the new amount via `aria-live="assertive"` |
| `HostedRedirect` | `url`, `resume?` | `isHostedUrl` allow-list from runtime config (`checkout.stripe.com`, `invoice.stripe.com`, `billing.stripe.com`); stores resume token in session storage; `location.assign` |
| `ReturnHandler` | — | reads `checkout|payment_method|reactivation` once, renders F7 state, then `navigate({search:''},{replace:true})` |
| `ActionGate` | `action`, `children` | uses `canAct`; disabled + shell read-only tooltip when `readOnly` (except `reactivate`) |
| `ProblemPanel` | `error`, `onRetry` | per-section; message via `problemMessage`; "Copy details" copies `traceId` |
| `ReasonDialog`, `ConflictDialog`, `TenantHeader`, `CsvDownload`, `DataTable` | operator | as spec §7.9–7.12 |

### 10.2 Page composition rule

Each page is a thin composition of independent **sections**; each section owns its query and its own loading/error/empty states so one failing service never blanks a page (spec §5.1). A section is `Suspense`-free: it renders a skeleton from `isPending`, a `ProblemPanel` from `isError`, data otherwise.

---

## 11. Screen designs (call order and states)

Only what the spec leaves open or what has implementation consequences; copy and layout are in spec §6.

### 11.1 F1 Plan and limits
Sections: `SubscriptionCard` (B-P1), `LimitsPanel` (ENT-T1 + UM-T1 + P-27 joined in a pure `buildLimitRows()` — a table-driven function returning rows for the nine rows of spec §6 F1; rows lacking a "used" source render limit only), `TrialPanel` (P-1 when `trialLayout`). Initial fetches are parallel; none waits for another. `manual` provider and `collectionPaused` are display modes of `SubscriptionCard`. Workflow-template and tender "used" counts are omitted until COM-FE-Q6.

### 11.2 F1a Change plan
`PlanComparison` reads a Product-owned static table `plan-catalogue.ts` (versioned, display only, COM-FE-Q4) — **never an amount the user confirms**. Selecting a plan runs `previewPlanChange`; upgrade → `PreviewConfirm` → B-P4 `{target_plan, record_version, preview_id}`; downgrade → blockers list (each blocker `code` mapped to a fix-it link table: `sso_idp_configured` → `navigate('admin','/…/sso')`; unknown codes show `detail` text with no link) and Confirm disabled while `!check.allowed`. Outcomes per spec §5.3 using `PlanChangeOutcome`.

### 11.3 F1b Start subscription
Form state: plan, interval, seats (`min = minSeats`). Continue → B-P2 → shows `price` → "Pay with Stripe" → `HostedRedirect`. Annual option only if B-P2 does not answer `PRICE_NOT_AVAILABLE` for it (probe lazily on interval change, not preloaded). Return handled by `ReturnHandler` (§12.3).

### 11.4 F2 Usage
`PeriodHeader`, `TokenMeterCard` (split bar), `ApiMeterCard`, `FreshnessNote` (`ingestLagSeconds > 300`, activation inactive). `404 TENANT_NOT_METERED` handled in the query layer so components never see it.

### 11.5 F3 / F3a / F3b Seats
Meter from B-P1 `licensed_seats` + P-27; history from B-P9; dialogs per §5.4–5.5. `BuySeatsDialog` reads `?buy=<n>`; `n` is clamped to 1–1000 and `licensed+n ≤ 100000` client-side as a convenience (server authoritative). The scheduled-reduction dialog omits the in-use line when `seats_in_use === null`.

### 11.6 F4 Invoices and payment
Three independent sections (payment methods, contact, invoices) plus the past-due/cancelled panel. Invoice row "View" = `<a target="_blank" rel="noopener noreferrer" href={hostedInvoiceUrl}>`, URL host-checked with `isHostedUrl`; no link when `hosted_invoice_url` is empty (e.g. `INVOICE_NOT_FINALISED`). Filters (`status`, `kind`) live in the URL query; `useInfiniteQuery` with a "Load more" button.

### 11.7 F5 Token add-ons
`useTokenPacks` → `addonGate`. Quantity stepper bound to pack and trial/monthly caps. Buy → `PurchaseTracker` (§12.1). Terms checkbox is unticked on every dialog open and sets `accept_terms: true`.

### 11.8 F6 History
`useHistory` infinite list; `cause` → label via a closed map with a neutral fallback; `actor` shown verbatim (customer-safe from the server).

### 11.9 Operator screens
All tenant-scoped pages mount under `TenantShell` (resolves `TenantHeader`, provides `tenantId`, `writesEnabled`). Per-screen API mapping is spec §6 O6–O15. Implementation notes:

| Screen | Notes |
|---|---|
| O6 | Tabs load independently. `404 SUBSCRIPTION_NOT_FOUND` → "No billing account" and trial actions. Ledger rows render `event_type/status/outcome` only. Replay button only for `failed` or stuck rows. |
| O7 | Adjustment and refund dialogs show amount+currency in the confirm label; refund amount ≤ refundable (server value shown on `REFUND_EXCEEDS_PAID`). Category list depends on `kind`. |
| O8 | After any write, `pollUntil(() => ent.version > v0, {every: 2000, max: 10000, dedupe:false})`. Trial-profile purge requires typing the tenant slug. |
| O9 | `404` from B-O18 → "Not available in this environment". Remove-unused surfaces `PACK_PARTIALLY_USED`. |
| O10 | Month picker bound to `?month=`; `correction_id` has a copy button and is cached for O11. |
| O11 | Cursor list; tenant name resolved lazily per row via `useTenantName(id)` (batched by React Query's cache, one O-8 call per distinct id). `If-Match` header carries `record_version`. |
| O12–O14 | Run/cert ids persisted in session storage under `billing-operator:runs` / `:certs`; "paste an id" input (COM-FE-Q11). O14 reads the JSON from `cmd/certify` with `FileReader`, parses with a size limit (1 MiB), previews, never uploads raw bytes anywhere else. Review button visible only if the authorizer exposes `review:certifications` (COM-FE-Q12); otherwise visible but the server decides and `403` is explained. |
| O15 | `CsvDownload` fetches with the SDK client (bearer), reads `Content-Disposition` filename, saves via `Blob` + `URL.createObjectURL` (revoked after click). |

---

## 12. Purchase, activation and return flows

### 12.1 `PurchaseTracker` state machine [D]

```
            ┌──────────────┐ pending_payment   ┌───────────┐
 start ───▶ │  processing  │ ─────────────────▶│ processing│ (poll 2 s ×10, then 5 s)
            └──────┬───────┘                   └───────────┘
                   │ requires_action
                   ▼
        ┌─────────────────────┐ payment_session → B-P23 → redirect (resume token stored)
        │   needs_customer    │ 3ds → hosted route available? yes → redirect; no → unsupported_3ds (terminal, "nothing added")
        └─────────────────────┘
   confirmed ─▶ paid_activating ─(activationDone)─▶ done
   failed ─▶ failed(decline_reason)      expired|cancelled ─▶ not_completed
   poll budget (2 min) exhausted while paid_activating ─▶ paid_slow (stays visible, polling stops, text per §2.5)
   poll budget exhausted while processing ─▶ still_processing ("we'll email you")
```

Invariants (unit-tested as a table): the tracker **never** exposes a pay action from `paid_activating`, `paid_slow` or `done`; `paid_slow` is not a failure; a purchase is never created by the tracker (it only follows).

Activation checks (`activationDone`) read: seats → `useSeatUsage` (poll 3 s); add-on → `useUsage` (poll 5 s) compared with `L0` captured **before** the buy call; plan → `useSubscription` (5 s) then session refresh and ENT version. Polls pause on `document.hidden` (the `usePolling` hook subscribes to `visibilitychange`) and resume with an immediate fetch.

### 12.2 Hosted redirects

All redirect URLs flow `Billing response → HostedUrl (branded type) → HostedRedirect`. `HostedUrl` can only be produced by `asHostedUrl(raw, allowList)`; components accepting a plain `string` for navigation are a lint error (custom rule `no-raw-location-assign`). Resume token = `{ kind, purchaseId?, startedAt }` in session storage (`billing:resume`), cleared by the matching tracker on terminal state or by sign-out.

### 12.3 Return from provider (F7)

`ReturnHandler` runs once on mount: parse query → clear query (`replace`) → dispatch to a state:

| Query | Runs | Until |
|---|---|---|
| `checkout=success` | poll B-P1 5 s ×36, then 30 s while visible | `status==='active'` → hand over to the shell A5 flow (`navigate`/shell hand-over; COM-FE-Q5) |
| `checkout=cancelled` | message, link to F1b | — |
| `reactivation=success` | poll B-P1 5 s ×36 → `useRefreshSessionContext()` | `active`, `readOnly` cleared |
| `reactivation=cancelled`, `payment_method=cancelled` | message | — |
| `payment_method=updated` | poll B-P15 3 s ×20 | new default card present |
| none, with a resume token for an add-on | resume B-P21 polling | terminal |

`ReturnHandler` reads the query **before** any other effect (rule: it is rendered above the page router in the tenant `App`), so WS-COM-4's forwarded query is not lost.

---

## 13. Server state, polling and caching

* `QueryClient` defaults: `retry: false` (SDK retries), `refetchOnWindowFocus: true` for B-P1/ENT/UM only, `gcTime` 5 min, `structuralSharing` on.
* Poll intervals are **data**, in `domain/pollPlans.ts` (table of spec §8.2), so they are tested and tuned in one place. `usePolling(plan, fn)` = recursive `setTimeout` with a plan `[{every, times}, …, {every, until}]`, abortable, with `hidden` pause.
* After any billing mutation: invalidate `['subscription']`; plus per the table in spec §8.3.
* Query keys carry `tenantId`; a tenant switch cannot show another tenant's data (the shell remounts the remote on workspace switch; belt-and-braces via the key).
* The quota banner (WS-COM-8) is in the shell; if the SDK later offers a shared query, `useUsage` is its source — no duplicated polling in the remote.

---

## 14. Error handling

### 14.1 Normalisation (`shared/domain/errors.ts`)

```ts
interface AppError {
  code: ErrorCode;               // canonical, upper-case, service-agnostic
  status: number; traceId?: string; retryAfterSeconds?: number;
  fields?: {field: string; message: string; code?: string}[];
  ext: Record<string, unknown>;  // required_permission, record_version, purchase_id, seats_in_use, blockers, trial_cap, …
  source: 'billing'|'entitlements'|'usage'|'gateway'|'iam'|'unknown';
}
```

Alias table (spec §9.3): `FORBIDDEN | INSUFFICIENT_ROLE | INSUFFICIENT_PERMISSION → FORBIDDEN`; `DB_UNAVAILABLE | DATABASE_UNAVAILABLE → DEPENDENCY_UNAVAILABLE`; `VALIDATION_ERROR | VALIDATION_FAILED → VALIDATION`; `IDEMPOTENCY_KEY_REUSED` (422 or 409) → one code. Codes are compared case-insensitively and read from `errorCode`, `code`, `error` in that order (gateway `ErrorResponse`, IAM `seat_limit_reached`). **No component branches on `source`.**

### 14.2 Message selection

`messageFor(AppError, context)` returns an i18n key + params from `errors.<CODE>[.<context>]`. Context-specific entries exist where the spec gives different copy per screen (e.g. `COLLECTION_PAUSED`, `ADDON_NOT_ELIGIBLE.<ineligible_reason>`). `detail` is never the main text; `traceId` is copyable.

### 14.3 Handling matrix (implementation decisions)

| Class | Handling |
|---|---|
| `VALIDATION` | map `fields[].field` → form field errors (snake_case → form names via a per-form map) |
| `PREVIEW_STALE` (409) / `PREVIEW_EXPIRED` (410) | `PreviewConfirm` refetches, shows new amount, requires another click |
| `OPTIMISTIC_LOCK_CONFLICT` | refetch the resource, show the diff banner, preserve typed user input |
| `REQUEST_IN_PROGRESS`, `CONCURRENT_UPDATE` | wait `retryAfterSeconds`, resend **once automatically** with the same key; then ask the user |
| `SEAT_PURCHASE_IN_PROGRESS` | swap the dialog for `PurchaseTracker(ext.purchase_id)` |
| `PROVIDER_*`, `*_UNAVAILABLE`, `REQUEST_TIMEOUT` | "try again"; "nothing was charged" **only** if outcome is known (§14.4) |
| 403 `FORBIDDEN` (tenant) | refresh session context, re-render; screens hide |
| 403 `DENY_TENANT_READ_ONLY` on `reactivate` | support fallback panel (§10.2 of spec) |
| 404 `ROUTE_NOT_FOUND` on B-P6/7, B-P19–23, B-O18 | feature-off state, not an error (query layer returns `{off:true}`) |
| first operator `403` on a read | environment banner "Commercial operator routes are not enabled" |
| Unknown code | generic message + `traceId` copy |

### 14.4 Outcome unknown

Timeout, `NetworkError`, or `5xx` (excluding gateway denies) on a purchase/write → command returns `unknown_outcome`; UI never says failed/not charged; it re-reads (B-P1 `open_purchases`, B-P8/B-P21 if id known) and shows the real state; "Try again" reuses the key (spec §9.5). A test per purchase command forces `TimeoutError` and asserts the copy and the re-read.

### 14.5 Page-level

`MFEErrorBoundary` per page with `resetKeys={[pathname]}`; errors thrown during render show a "Something went wrong" panel with the trace/correlation id and a link back to F1 (or the operator home). Query errors never throw to the boundary (sections handle them).

---

## 15. Authorization, gating and step-up

1. **Three layers, in order of authority:** server (`actions_available`, role checks) ≫ `ActionGate`/`canAct` ≫ route guard (`RequirePermission`). The UI never infers an action from role+status (COM-UX-1); roles gate only nav visibility and route entry.
2. Tenant UI permissions (`read:billing`, `download:invoices`, `manage:subscription`, `change:plan`, `cancel:subscription`, `manage:payment-method`) are consumed via `useHasPermission`; the owner-only trial add-on check adds `roles.includes('tenant_owner')` (spec §2.8).
3. `readOnly` disables every control except `reactivate` (COM-UX-12). Controls Billing still lists in read-only (`edit_billing_contact`, `update_payment_method`) are hidden (spec §2.7).
4. Operator: `useIsOperator()` + `read:platform` to view, `manage:platform` for write controls; `review:certifications` when exposed (COM-FE-Q12).
5. Step-up: per §9.3, for O6 conversion stub / reversal / saga refund; O7 adjustment / refund / disposition; O13 price rows / packs; O14 review. Policy table lives in `operator/domain/rules/stepUpPolicy.ts` (data, one line per action).

---

## 16. Security

| Topic | Design |
|---|---|
| Card data | Never in the app. No Stripe.js, no iframes, no `payment` form fields. ESLint `no-restricted-syntax` forbids `<iframe>`, `<input autocomplete="cc-*">`, and a dependency-cruiser rule forbids `@stripe/*` imports |
| Redirect targets | Only `HostedUrl` (allow-listed host, `https:`), taken from a Billing response; never built in the browser, never from query parameters |
| Open redirect | Query params (`checkout`, `payment_method`, `reactivation`) are matched against a closed enum; anything else is ignored. No `redirect=`/`next=` parameters are accepted |
| `client_secret` | Never stored, logged, put in a URL or serialised into query cache: the command strips it before caching (`ClientAction` mapped to `{type}` only) while Phase 1 has no 3DS component (COM-FE-Q2). If option (b) is ever chosen it lives in component memory only |
| Logging | `getLogger` calls pass ids and codes only; a redaction test runs the logger over every command's failure path with a fixture containing emails, tax ids, `client_secret`, and asserts none appear |
| PII | Billing contact and tax id render in F4 only; never written to storage; never in telemetry attributes |
| Identity headers | never set (SDK refuses) |
| XSS | React escaping; no `dangerouslySetInnerHTML`; server strings (`decline_reason`, `detail`, `note`) rendered as text; `hosted_invoice_url` host-checked before use as `href` (blocks `javascript:`) |
| `rel` | all external links `rel="noopener noreferrer"` |
| CSP | no change needed (full-page redirects). Documented as an assumption; WS-COM-11 only if COM-FE-Q2(b) |
| File input (O14) | parse as JSON in memory, 1 MiB limit, schema-check against `CertificationRequest`, never `eval` |
| CSV (O15) | downloaded as `Blob` with the server's filename sanitised to `[A-Za-z0-9._-]` |
| Tenant isolation | adapter factory closes over `tenantId` (§5.2); contract test over all adapters; operator build contains no `/v1/tenants/` (§4.3) |
| Supply chain | lockfile committed; SDK versions pinned exactly; `npm audit` in CI; no postinstall scripts beyond `hooks:install` |

---

## 17. UI, accessibility and i18n

* **Design system:** Tailwind 4 + daisyUI 5, same tokens as `mfe-admin`; the remote draws only its page.
* **Accessibility (WCAG 2.2 AA):** meters use `role="meter"` plus text; state is never colour-only (icon + word on every chip); dialogs trap focus and return it to the trigger; `PreviewConfirm` announces amount changes with `aria-live`; polling status uses `role="status"` (polite) and never steals focus; tables have captions and sortable headers are buttons; operator dialogs label the destructive action in the button text. `axe-core` runs over every page state in `test/a11y`.
* **i18n:** `registerNamespace('billing', …)` / `('billing-operator', …)`; `en.json` Phase 1. No string concatenation for sentences (ICU params); money via `formatMoney`, dates via `formatDate`; the "resets on 1 January at 05:30 (00:00 UTC)" sentence is built from the UTC instant and the user's zone by one helper `formatResetTime`. Plurals through ICU.
* **Responsive:** desktop-first, tablet supported (≥ 768 px); tables collapse to stacked rows under 768 px.
* **Time:** all server times are RFC 3339 UTC; parsed once in mappers to `Date`.

---

## 18. Observability

* Logger per build (`getLogger({mfe})`): events `purchase.started|confirmed|failed|unknown_outcome|slow_activation`, `return.handled`, `operator.write.sent|conflict|failed`, each with ids and codes only.
* Metrics (`getServiceMeter`), all Tier 3 under the Enterprise Platform Observability Standard: `billing_billing_*` (tenant) and `billing_operator_*` (operator): `api_requests_total`, `api_request_duration_seconds`, `purchases_total{kind,outcome}`, `purchase_activation_duration_seconds{kind}` (from `confirmed` to in force: the spec's ≤60 s target and the 2-minute give-up), `billing_operator_writes_total{action,outcome}`. The inventory, rules, dashboards, alerts, SLOs and runbook are in `docs/observability/metrics.md`; `test/unit/metrics` keeps it honest. (Supersedes the first draft's `billing_purchase_total` and others, which were never emitted.)
* Traces: `traceId` from problem responses is attached to the log event and shown to the user for support.
* Frontend error rate and `paid_slow` count feed the Commercial on-call dashboard (owner: Commercial team).

---

## 19. Configuration, local development and release

### 19.1 Runtime config (read from the shell's `/config` and `runtime.json`; read-only)

| Key | Default | Used for |
|---|---|---|
| `billing.hostedAllowList` | `["checkout.stripe.com","invoice.stripe.com","billing.stripe.com"]` | `isHostedUrl` (spec §7.6) |
| `auth.operatorRealm` | — | operator gate |
| `operatorMfaFreshnessSeconds` | `900` | step-up |
| `billing.pollPlans` (optional override) | built-in | tuning without a release |

### 19.2 Local development

`dev:tenant` (5010) and `dev:operator` (5011) serve `remoteEntry.js`; shell `config/remotes*.local.json` entries point at them. A **mock server** `dev/mock-commercial/server.mjs` (as `mfe-admin`'s `dev:mock-iam`) implements the happy paths and scripted faults (decline, 3DS, preview stale, collection paused, feature-off 404, slow activation) from the pinned Swagger fixtures, so every screen state is reachable without Stripe or the services (which are not deployed anywhere yet).

### 19.3 CI pipeline

lint → `arch-lint` → typecheck → unit → integration → contract (`contracts:check`) → both builds → bundle isolation (§4.3) → bundle budget (initial JS per remote ≤ 250 kB gzip [D], tuned at C0) → a11y → browser (Playwright against the shell with both remotes). Coverage gate as `mfe-admin` (`coverage-gate.mjs`); domain layer target ≥ 95 %, overall ≥ 85 % [D].

### 19.4 Release

Semantic version per build; each release publishes the manifest entry (`entry`, `version`, `ownerDomain`, `integrity`) to the owning deployment's manifest only. Tenant and operator images and Helm releases are independent. Rollback = repoint the manifest entry. A feature switch in an environment (token add-ons, seat purchase) needs **no** frontend release: the UI discovers it from `404 ROUTE_NOT_FOUND`/`actions_available` (until COM-FE-Q19 gives an explicit `features` object).

---

## 20. Testing

### 20.1 Pyramid

| Level | Tooling | What |
|---|---|---|
| Unit | rstest | domain rules (§8.3) incl. table-driven status × action × role × readOnly matrix from spec §10.1; `Money`; `formatResetTime`; idempotency-key lifecycle; `PurchaseTracker` machine (fake clock); `ProblemMapper` alias table; `isHostedUrl` (incl. `javascript:`, userinfo tricks, punycode); poll plans |
| Component | RTL + happy-dom, `createTestPlatform`, `mockApi` | every page in every state of spec §10.1; dialogs; `PreviewConfirm` stale/expired; meters |
| Integration | rstest + mock server | whole flows with fake timers: trial→paid return, upgrade, downgrade with blocker, buy seats incl. 3DS-unsupported, add-on with `payment_session`, cancel/resume, reactivate, card update, each operator write incl. conflict and unknown outcome |
| Contract | `contracts:check`, fixtures | pinned Swagger equals source; every adapter response fixture validates against the generated types; adapter path assertions (tenant prefix, operator prefix, no `/internal/`, no `/webhooks/`); Idempotency-Key present on every `req` route (derived from spec §11 table kept as `test/contract/adapters.test.ts`) |
| Browser | Playwright | shell mounts `billing` at `/t/<slug>/billing` and `billing-operator` at `/operator/billing`; deep link survives sign-in and reload; forwarded `/billing?checkout=success` (WS-COM-13); redirect to a stubbed hosted host |
| A11y | axe-core in Playwright | every route, light/dark, keyboard-only purchase |
| Security | unit | logger redaction; no `client_secret` in cache or logs; bundle isolation; lint rules |

### 20.2 Critical-path acceptance tests (must pass before C2/C3 exit)

1. A confirmed seat purchase shows "activating" until P-27 shows the new count; polling stops at 2 min and the paid state remains; no second pay control is ever rendered.
2. Replaying B-P20 after a timeout with the same key (server answers `200` + `Idempotent-Replayed`) yields one purchase in the UI.
3. `PREVIEW_STALE` during confirm shows the new amount and requires a second explicit click; the second call uses a fresh `preview_id` and the **same** idempotency key only if the input is unchanged.
4. Read-only tenant: all controls disabled except Reactivate; Reactivate with `403 DENY_TENANT_READ_ONLY` shows the support fallback.
5. Operator write with `409`: dialog shows theirs/yours/current, nothing is resent.
6. Tenant bundle contains no operator strings; operator bundle no tenant routes.

### 20.3 Test data

Fixtures are generated from the pinned Swagger examples where present and otherwise hand-built and validated against generated types, stored in `test/fixtures/<service>/`. The status matrix fixture covers: trial, active, active+auto_renew off, past_due, cancelled, suspended, collection_paused, manual provider.

### 20.4 Lint rules (custom, in `eslint.config.js`)

`no-restricted-imports` (operator-only hooks in `src/operator` and `src/shared`; `@stripe/*` everywhere); `no-raw-location-assign`; `no-restricted-syntax` for `<iframe>`; adapter-template literal check (`/internal/`, `/webhooks/`); `no-cross-build-import` (also in dependency-cruiser).

---

## 21. Delivery plan

Aligned to spec §13. Estimates are relative sizing, not commitments [D].

| Phase | Deliverables | Depends on | Size |
|---|---|---|---|
| **C0 Foundation** | repo, two build targets, CI incl. isolation/budget, generator + pinned contracts, domain (money, limits, status, errors, idempotency), shared components, composition roots, mock server, ADR 0001 (two remotes, TanStack Query, no Zustand) | WS-COM-1–4, 10, 13 (shell) | L |
| **C1 Read the bill** | F1 (read), F2, F3 (read), F4 (read, `hosted_invoice_url`), F6; quota/limits rows | tenant routes deployed + gateway routes (COM-FE-Q18) | M |
| **C2 Buy within subscription** | F3a, F3b, F5, `PurchaseTracker`, activation, seat hand-off in `mfe-admin` | C1; feature switches on; COM-FE-Q2 decided | L |
| **C3 Change subscription** | F1a–c, F1b, F4a–c, F7 `ReturnHandler`; session refresh | C2; COM-FE-Q3/4/5; AE-52 | L |
| **C4 Operator, one tenant** | `TenantShell`, `useGuardedMutation`, O6–O10 | operator path live (CD-52) | L |
| **C5 Operator, platform** | O11–O15 | C4; COM-FE-Q11 | M |

Each phase ships behind its screens being reachable only when the underlying route exists (the feature-off logic of §14.3), so partially deployed backends do not break the remote.

---

## 22. Open items, assumptions and risks

### 22.1 Decisions this LLD asks reviewers to confirm

| # | Decision | Reviewers |
|---|---|---|
| D-1 | Two builds / two images / two Helm releases from one repo (spec COM-FE-Q1) | web-shell, IAM, Commercial |
| D-2 | Hand-written endpoint functions with spec IDs; generated types only (SW-1) — alternatively ask Billing to add `operationId`s so a full client can be generated | Commercial backend |
| D-3 | Bundle isolation check by string scan (§4.3) | Platform |
| D-4 | Static `plan-catalogue.ts` for F1a display until COM-FE-Q4 | Product |
| D-5 | Closed unions with `unknown` fallback for server enums (SW-6) | Frontend |
| D-6 | Poll plans are data and overridable from runtime config | Frontend |
| D-7 | `ReturnHandler` above the router to survive WS-COM-4 forwarding | web-shell |

### 22.2 Spec open questions this design depends on

COM-FE-Q2 (3DS hosted page — design ships the `unsupported_3ds` branch), Q3 (return URLs / `purchase=` param), Q4 (plan prices), Q5 (post-conversion hand-over), Q6/Q7/Q8 (used counts, add-on balances, `source` badge — rows omitted until available), Q10 (invoice download), Q11 (operator list routes — session-storage workaround), Q12 (`pci_owner_reviewer` in UI), Q13 (step-up policy), Q14 (live events), Q19 (feature discovery).

### 22.3 Risks

| # | Risk | Mitigation |
|---|---|---|
| R-1 | None of the Commercial services is deployed; Swagger may drift before release | pinned contracts + `contracts:check`; mock server; contract tests in CI |
| R-2 | SDK API names in §6 come from the `mfe-operator` LLD, not from `1.0.0-alpha.11` source | spike in C0 week 1; any gap raised with SDK team |
| R-3 | Billing `docs/errors.md` is out of date; error shape is taken from Swagger `ProblemResponse` | `ProblemMapper` reads both shapes; COM-FE-Q15 |
| R-4 | IAM P-1/P-27/O-8 shapes are not in the supplied Swagger files | hand-written fixtures from the spec; add IAM Swagger to `contracts/` when available |
| R-5 | Activation can exceed 2 min (Entitlements/Usage outage) | `paid_slow` state keeps the purchase visible; metric + alert on `billing_activation_seconds` p95 |
| R-6 | Operator `GET` retries (×2) on writes via PUT/DELETE multiply requests | all operator writes carry Idempotency-Key; Entitlements writes are upsert/version-checked |
| R-7 | Return URL without slug (WS-COM-4) not delivered by the shell | deep-link browser test is a C0 exit criterion; fall back to COM-FE-Q3 (Billing adds the slug) |
| R-8 | Tenant admin could see owner-only controls briefly after a role change | `403 FORBIDDEN` triggers session refresh and re-render (§14.3) |
