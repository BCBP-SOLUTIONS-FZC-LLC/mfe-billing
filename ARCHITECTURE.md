# Architecture

This document describes the structure, dependency direction, runtime flows, state, error handling, security and deployment of `mfe-billing`. The design rationale and every requirement ID live in the LLD ([`docs/lld/mfe-billing-lld.md`](docs/lld/mfe-billing-lld.md)); screen behaviour and copy live in the product spec (`commercial-product-screen-spec.md`). This file describes what the code **is**, and says where it differs from the LLD.

`mfe-billing` is a **private Rsbuild application** (Node.js 22+, React 19, React Router 7, TanStack Query 5, Tailwind 4 + daisyUI 5) built on the platform SDK (`@bcbp-solutions-fzc-llc/frontend-sdk` `1.0.0-alpha.12`). It is not a standalone app. It builds **two Module Federation remotes from one codebase**, which [web-shell](https://github.com/BCBP-SOLUTIONS-FZC-LLC/web-shell) mounts:

| Remote | Build | Mounted by the shell at | For |
|---|---|---|---|
| `billing` | `BUILD_TARGET=tenant` → `dist/tenant` | `/t/<slug>/billing/*` | A tenant's owner and admins: plan, usage, seats, add-ons, invoices, history |
| `billing-operator` | `BUILD_TARGET=operator` → `dist/operator` | `/operator/billing/*` | Platform operators: one tenant's commercial state, and platform-wide queues |

| This repo owns | Lives elsewhere |
|---|---|
| The two remotes' screens, routing and local state | The shell frame, sign-in, session, the sidebar, banners (`web-shell`; see [`docs/handoff/web-shell-handoff.md`](docs/handoff/web-shell-handoff.md)) |
| Adapters to Billing, Entitlements and Usage & Metering, and the IAM reads the screens need | The services themselves, their authorisation decisions, tenant membership (the gateway and the services) |
| Money, idempotency, hosted-redirect safety, the purchase tracker and error vocabulary | Card entry, 3-D Secure, payment pages (the provider's hosted pages: this UI never sees a card) |
| The Swagger pins under `contracts/` and the types generated from them | The Swagger files' source of truth (each service) |
| Two container images and their release pipeline | Cluster rollout, each environment's manifest and `runtime.json` (deploy pipeline) |

The remotes take **no props**. They read the user, workspace, permissions, locale and runtime config from the SDK, as every other remote does.

---

## Layer model

`src/` follows the Frontend Architecture Constitution: **presentation → application → domain**; infrastructure implements the ports the application defines; `app/` is the composition root. A rule is only a rule here if a tool fails the build when it is broken: [`.dependency-cruiser.cjs`](.dependency-cruiser.cjs) (`npm run arch-lint`) and `eslint.config.js` hold them.

```mermaid
graph TD
    subgraph build["one build target"]
        app["app/ — routes, providers (composition root)"]
        pres["presentation/ — pages, dialogs, components, query hooks"]
        appl["application/ — ports"]
        dom["domain/ — types and rules (pure)"]
        infra["infrastructure/ — adapters, mappers"]
    end
    shared["shared/ — money, errors, tracker, polling, components"]
    app --> pres
    app --> infra
    pres --> appl
    pres --> dom
    appl --> dom
    infra -. implements .-> appl
    infra --> dom
    pres --> shared
    infra --> shared
    dom --> shared
```

The rules, by their names in `.dependency-cruiser.cjs`:

| Rule | Says | Why |
|---|---|---|
| `tenant-not-operator`, `operator-not-tenant` | The two builds never import each other | Operator code must never be in the tenant bundle or served from the tenant origin |
| `shared-imports-no-build` | `src/shared` imports neither build | Shared code stays usable by both |
| `domain-pure`, `domain-no-layers` | `domain` imports no npm package and no other layer | Money, status and tracker rules are plain functions, testable without React or the SDK |
| `application-no-ui-infra` | `application` imports no presentation, infrastructure or `app` | Ports point inward |
| `presentation-no-infra` | `presentation` never imports `infrastructure` at runtime (type-only is allowed) | Screens get services by injection, so a test can replace the network |
| `no-stripe` | No Stripe package anywhere | Card data is never handled (see Security) |
| `no-other-http-libs` | No axios, swr, ky | HTTP is the SDK `ApiClient` |
| `no-circular`, `src-not-to-test`, `no-unresolvable` | Hygiene | |

ESLint adds three restrictions that dependency-cruiser cannot express: the operator build and `src/shared` may not import the tenant session hooks (`useSessionContext`, `useReadOnly`, `useFeatureFlag`, `useSwitchWorkspace`, `useRefreshSessionContext`); no `<iframe>`; and `window.location.assign` only inside `src/shared/lib/hostedRedirect.ts` (the last two are `no-restricted-syntax` rules).

### Source layout

```
src/
  shared/                          used by both builds
    domain/        money, idempotency, hosted (URL allow-list), errors, purchase (tracker state machine),
                   pollPlans, meter                                       (pure; no npm imports)
    infrastructure/api/            scope.ts (SDK client wrapper), problem.ts (SDK error → AppError), generated/ (types)
    lib/           polling, i18n (NsProvider/useMsg), errorMessage, resume, hostedRedirect
    presentation/components/       Money, LimitMeter, StatusChip, ProblemPanel, Dialog, PreviewConfirm, Section
    styles/        theme (same as the other remotes)
  tenant/                          the `billing` remote
    App.tsx                        federation expose: default export, no props
    app/           routes.tsx (a guard per route, ReturnHandler above the routes), providers/TenantProviders.tsx
    domain/        types, rules (canAct, activationDone, limit rows, seat clamps), planCatalogue (display only)
    application/   ports.ts (BillingPort, EntitlementsPort, UsagePort, IamPort)
    infrastructure/api/            adapters.ts (the only place that knows a URL), mappers.ts
    presentation/  pages/ dialogs/ components/ (ActionGate, PurchaseTracker, ReturnHandler) features/ (queries, services, useCommand)
    locales/ messages.ts           the tenant text catalogue
  operator/                        the `billing-operator` remote
    App.tsx  app/routes.tsx  app/providers/OperatorProviders.tsx
    domain/rules.ts                reason, step-up policy, refund categories, limit overrides, ids
    infrastructure/api/ops.ts      createOps(client): every /v1/operator route
    presentation/  pages/ (nine screens + Reports)  components/ (ActionDialog, ActionButton, TenantShell)  features/
    locales/ messages.ts
contracts/        pinned swagger.json for Billing, Entitlements, Usage & Metering
scripts/          gen-api-types.mjs (swagger → types), contracts.mjs (check | pin)
config/           remote-manifest-entry.mjs (writes the manifest entry), runtime.local.json
dev/mock-commercial/   a local stand-in for the tenant routes (not a contract)
test/             unit, contract, integration (+ fixtures)
```

`src/operator/application/` is empty on purpose: the operator screens call `createOps` directly through an injected `Ops`, and have no port layer yet. That is a deviation from the LLD's layout, not an oversight.

---

## Two remotes, one codebase

`rsbuild.config.ts` reads `BUILD_TARGET` and picks the remote's `name`, its `./App` expose (`src/<target>/App.tsx`) and its `dist/<target>` output. The remote-only environment has no standalone page; the shell is the host. `npm run build` builds both and then runs `.github/scripts/bundle-isolation.mjs`, which fails if

- the tenant bundle contains `/v1/operator/`, `billing-operator` or `operator/billing`; or
- the operator bundle contains `/v1/tenants/`, `useSessionContext` or `/seat-usage`; or
- either contains `/internal/`, `/webhooks/`, `js.stripe.com` or `@stripe/`.

The import rules stop most leaks at the source; the bundle scan catches what a bundler or a barrel file could still pull in. Each image is built from exactly one `dist/<target>` (the Dockerfile's `BUILD_TARGET` build argument), and the smoke script repeats the same scan on what the container serves.

`ownerDomain` in each build's manifest entry is `billing`. The spec says `commercial`, which the SDK's domain registry does not contain; the shell would refuse the manifest. See the web-shell handoff, decision D-1.

---

## Mounting and providers

The shell's `RemoteBoundary` loads `./App` and renders it with no props. `App.tsx` of each build:

1. registers its text catalogue (`messages.ts` → `registerNamespace`) and the shared catalogue,
2. wraps everything in `NsProvider` (namespace `billing` or `billing-operator`),
3. mounts its providers (`TenantProviders` or `OperatorProviders`): **a fresh `QueryClient` per mount, cleared on unmount**, and the adapters,
4. renders its routes under the router the shell already provides, or its own `BrowserRouter` when run without one.

The SDK `ApiClient` is created **lazily** (on first call): the runtime config must be loaded first, and a remote is evaluated before that. Mutations are never retried automatically; the SDK already retries safe reads.

There is no global client store. Server state is TanStack Query; the rest is component state. The one piece of cross-screen client state, an add-on purchase in flight, is a resume token in session storage (`shared/lib/resume.ts`), not a store. See [`docs/adr/0001-two-remotes-one-repo.md`](docs/adr/0001-two-remotes-one-repo.md).

---

## API request flow

```mermaid
sequenceDiagram
    participant P as Page / dialog
    participant Q as Query hook / useCommand
    participant A as Adapter (adapters.ts)
    participant H as makeHttp (scope.ts)
    participant S as SDK ApiClient
    participant G as Gateway → service
    P->>Q: user action or render
    Q->>A: billing.buySeats(input, key)
    A->>H: post(template, { params:{id: tenantId()}, body, key })
    H->>S: client.post(template, { idempotencyKey: key })
    S->>G: POST /api/v1/tenants/<id>/… (bearer, request id, Idempotency-Key)
    G-->>S: 2xx / problem+json
    S-->>H: response / ProblemError | NetworkError | TimeoutError
    H-->>A: data, or throws ApiFailure(AppError)
    A-->>Q: mapped domain value (snake_case → camelCase, secrets dropped)
```

Rules the code holds:

- **Templates, never URLs.** Every call is a route template with `:id`; the tenant id is `session.tenantId`, read through a closure in `createServices`. No adapter method takes a tenant id, so a page cannot ask for another tenant. `test/contract/adapters.test.ts` asserts every tenant URL starts `/v1/tenants/:id/` with that id, and every operator URL starts `/v1/operator/`.
- **Map at the edge.** `mappers.ts` turns wire shapes into domain types and is tolerant: unknown enum values become `unknown`, unknown actions are dropped, a pack without a price is dropped. `client_secret` of a 3-D Secure action is **removed here**, so it can never reach state, the query cache, a log or telemetry.
- **One idempotency key per intent.** `intentKeys()` hands out a key for a fingerprint of the user's input and reuses it on retry; a changed input, or starting again, is a new intent. Dialogs create the key, adapters pass it, the SDK sends it as `Idempotency-Key`.
- **Reads that decide "in force" are never shared.** `usage.get()` and `entitlements.get({ fresh: true })` pass `dedupe: false`: a poll must not be answered from a request that started before the payment.
- **Absence is a value.** `404 ROUTE_NOT_FOUND` on token packs means "feature off" (`{ state: 'off' }`); `404 TENANT_NOT_METERED` on usage is zero usage; a `404` on entitlements is "limits are being set up". Because TanStack Query forbids `undefined` data, the last one travels as `null` and is converted back in the hook's `select`.

### The error vocabulary

`shared/infrastructure/api/problem.ts` turns every SDK failure into an `AppError { code, status, fields, ext, traceId, source }`, and `shared/domain/errors.ts` canonicalises the three services' spellings (`INSUFFICIENT_PERMISSION` / `FORBIDDEN` / `INSUFFICIENT_ROLE`, `DB_UNAVAILABLE` / `DATABASE_UNAVAILABLE`, `VALIDATION_ERROR` / `VALIDATION_FAILED`) in one alias table; **nothing branches on the service**. `shared/lib/errorMessage.ts` picks the text key: the context-specific message, then the code's, then a generic one, and **never** the server's `detail`. `isUnknownOutcome` (timeout, network error, a plain `5xx`) decides whether a screen may say "failed". It may not: it says the result could not be confirmed, re-reads, and a user "Try again" reuses the same key.

---

## The purchase flow (tenant)

A purchase is the product's one irreversible tenant action, so it has one state machine, `trackerState()` in `shared/domain/purchase.ts` (a pure function, tested as a table).

```mermaid
stateDiagram-v2
    [*] --> processing: 202 pending_payment
    processing --> needs_customer: requires_action (payment session)
    needs_customer --> processing: customer returns from the provider
    processing --> still_processing: over 2 min, not terminal
    processing --> paid_activating: status confirmed
    still_processing --> paid_activating: status confirmed
    paid_activating --> done: in force
    paid_activating --> paid_slow: over 2 min, still not in force
    paid_slow --> done: in force (polling continues while the page is open)
    processing --> failed: failed
    processing --> not_completed: expired / cancelled
    processing --> unsupported_3ds: 3-D Secure with no hosted page
```

- **"Paid" is not "in force".** `done` needs activation, by kind: seats `licensed_seats ≥ seats_after`; add-on `usage.tokens.activation.active` **and** a limit above the one read *before* the purchase; plan change an active subscription on the target plan and a risen entitlements version (`activationDone` in `tenant/domain/rules.ts`). Until then the user sees "Payment received — activating", never a pay control.
- **A confirmed purchase never offers to pay again** in any state, including `paid_slow` (a test enumerates it).
- **Poll plans are data** (`shared/domain/pollPlans.ts`: purchase 2 s × 10 then 5 s up to 2 min; seats 3 s; add-on 5 s; conversion 5 s × 36 then 30 s while the page is open, and so on). `startPolling` pauses while the tab is hidden, ticks at once when it is visible again, treats a failed read as no result (it keeps going), and stops on request.
- **Hosted pages.** The only way off the page is `redirectToProvider(HostedUrl)`. A `HostedUrl` is a branded type only `asHostedUrl` can produce: `https`, no userinfo, no port, host on an allow-list (`checkout.stripe.com`, `invoice.stripe.com`, `billing.stripe.com` by default; the runtime-config flag `billing.hostedAllowList` replaces it). Anything else is refused and logged, never navigated to.
- **Returning.** The provider sends the user back to `/billing?checkout=…`, `?payment_method=…` or `?reactivation=…`. `ReturnHandler` is rendered **above** the routes, reads the query once against a closed enum, clears it with `replace`, then polls the subscription or payment methods. An add-on return has no query; the tracker resumes from the session-storage token. The shell's forwarding of a slug-free `/billing` URL is described in the web-shell handoff (§3.4).

---

## The operator write flow

Every operator write goes through one component, `ActionDialog` (`operator/presentation/components`), so the rules cannot be skipped screen by screen:

1. It shows the tenant (name and slug), a summary of the change, and "this is recorded with your name".
2. A **reason of 10–1000 characters** (trimmed) is required; Save is disabled until it is valid, along with the per-action validation and, for destructive actions, a typed confirmation.
3. For money and provider actions (`STEP_UP_ACTIONS` in `operator/domain/rules.ts`) it asks the SDK for a step-up. Reauthentication leaves the page, so the draft (values and reason) is saved to session storage in `useBeforeAuthRedirect`, restored once on return, then removed.
4. It sends one `Idempotency-Key` per input. An unknown outcome shows "could not confirm" and a **Try again** button that reuses the key; **nothing is resent automatically**, and a changed input gets a new key.
5. Writes are disabled when the tenant cannot be identified, but reads still work. Platform-wide screens (shortfalls, reconciliation, price book, certifications, reports) take the `platform` flag and need no tenant.

The operator build calls only `/v1/operator/…`. It never calls a tenant route, and it does not read the tenant session.

---

## State, caching and gating

| What | How | Where |
|---|---|---|
| Server state | TanStack Query; `retry: false` (the SDK retries safe reads); `refetchOnWindowFocus: false` by default; per-key `staleTime`: subscription 0, usage 30 s, entitlements and packs 60 s, payment methods 5 min | `tenant/presentation/features/queries.ts` |
| Refresh after a write | `invalidateBilling` invalidates the subscription and named extras; activation reads are polled, not cached | `queries.ts`, `PurchaseTracker` |
| Dialog flow state | component state; the idempotency key lives in a `useRef(intentKeys())` | dialogs |
| In-flight add-on across the provider redirect | one session-storage token | `shared/lib/resume.ts` |
| Operator drafts across a step-up | session storage under `draft:<action>`, removed on restore | `ActionDialog` |

**Gating.** A control exists only if the server lists its action in `subscription.actions_available` (`canAct` in `tenant/domain/rules.ts`); the UI never derives "may cancel" from the plan or the role. In a read-only workspace every control is disabled except Reactivate, and two (update card, edit contact) are hidden, because AuthZ would refuse them. Permissions from the shell (`read:billing`, `change:plan`, …) only decide which routes and entry points render; they are hints, and every call is authorised by the gateway.

**Money.** `Money = { amountMinor, currency }`, built only from integers; `money()` throws on a float. The client does no money arithmetic. `parseMajor` reads a typed amount with string handling, no floating point, and rejects more decimals than the currency has. `formatMoney` uses the currency's minor-unit digits for display only.

**Text.** User-visible text is always a key in a catalogue (`tenant/locales/en.json`, `operator/locales/en.json`, shared `common.json`); `test/unit/catalogue.test.ts` fails on a literal `t('key')` that no catalogue defines. The SDK's i18n loads the catalogue for the user's locale; the dates and numbers use the locale from `useLocale()`.

---

## Contracts and generated types

`contracts/<service>/swagger.json` are **pinned copies** of the services' Swagger files (`scripts/contracts.mjs pin` records them; `check` fails if a file drifted). `scripts/gen-api-types.mjs` writes TypeScript types from each file's `definitions` into `src/shared/infrastructure/api/generated/` (committed, never hand-edited; CI regenerates and fails on a diff). It leaves out `/internal/*` and `/webhooks/*` paths, which a browser must never call.

Billing's Swagger has **no `operationId`s**, so a full client cannot be generated; the endpoint functions in `adapters.ts` and `ops.ts` are hand-written and tagged with the spec's route IDs (B-P1…, B-O1…, ENT-*, UM-*), and the types are what is generated. Some operator response fields come out untyped (`saga`, `account`, `disputes`) and are treated as `unknown` records until the services type them. Three IAM reads (the tenant, seat usage and the operator directory) are not in the supplied Swagger; their mappers are tolerant and the shapes come from the spec only.

---

## Security

| Concern | Control |
|---|---|
| Card data | None is handled. Payment is a full-page redirect to a provider page. No Stripe package (dependency-cruiser), no iframe and `location.assign` only in `hostedRedirect.ts` (ESLint), the bundle scan rejects `js.stripe.com` |
| Open redirect / phishing via a returned URL | `HostedUrl` allow-list (https only, no userinfo, no port, listed host); the return query is a closed enum |
| `client_secret`, tokens | The mapper drops `client_secret`; tokens are the SDK's and never touch storage; no identity header is set by this code |
| Tenant isolation in the browser | The tenant id comes from the session only; no adapter accepts one |
| Operator code reaching tenants | Import rules, the `.github/scripts/bundle-isolation.mjs` scan, and one image per remote |
| Double charge | One idempotency key per intent, reused on retry; mutations are never auto-retried; an unknown outcome re-reads before saying anything |
| Operator write abuse | Reason, typed confirm and step-up in one dialog; the server decides authorisation |
| File downloads and uploads | CSV names are sanitised by `safeFilename` and the object URL revoked; the certification file is size- and shape-checked before sending |
| CSP | No change is needed: nothing in the page talks to the provider. If 3-D Secure were completed in the page the shell's CSP would need Stripe origins and this app new code; do not add them speculatively |

---

## Failure domains

| Step | Dependency | Posture | On failure |
|---|---|---|---|
| Remote load | the shell's manifest, `remoteEntry.js` | stop that area | `RemoteBoundary`'s message with Try again; the shell keeps running |
| A page renders | its own code | stop that page | `MFEErrorBoundary` (`mfe="billing"` / `"billing-operator"`) logs and shows a retry |
| Subscription (B-P1) | Billing | stop that section | A `ProblemPanel` with Try again; the other sections still render |
| Entitlements | Entitlements | degrade | "We couldn't check your plan" for the limits card only; no snapshot yet reads as "limits are being set up" and re-asks every 10 s, six times |
| Usage | Usage & Metering | degrade | The usage card shows a panel; `TENANT_NOT_METERED` is zero usage, not an error; ingest lag over five minutes adds "Usage may lag" |
| Token packs | Billing | degrade | Feature off → "Add-ons aren't available yet"; other errors → panel |
| IAM reads (tenant, seat usage) | IAM | degrade | Those sections show a panel with Try again; the rest of the page renders, and actions still come from Billing |
| Provider redirect | the provider | stop | The URL is refused unless allow-listed; the user stays on the page with a message |
| A purchase POST times out or returns `5xx` | Billing | **unknown outcome** | "We could not confirm whether this went through"; the page re-reads open purchases; Try again reuses the key |
| Activation never arrives | Entitlements, Usage & Metering | keep waiting | "Payment received — activating", slower text after 2 minutes, polling while the page is open; never a second payment |
| Operator write | Billing / Entitlements / Usage | unknown outcome as above | Never auto-resent |

---

## Key invariants

| Invariant | Where it holds |
|---|---|
| No card data is ever handled | `no-stripe` (arch-lint), the `no-restricted-syntax` rules for iframes and `location.assign` (ESLint), bundle scan |
| The tenant bundle contains no operator route; the operator bundle no tenant route | arch-lint rules, `bundle-isolation.mjs`, the smoke script on the served image |
| A tenant call always carries the session tenant id | adapters close over `tenantId()`; `test/contract/adapters.test.ts` |
| An action is shown only if the server lists it | `canAct`; tested over status × action × role × read-only |
| A confirmed purchase never offers to pay again | `trackerState` table test |
| Paid is not in force until activation passes | `activationDone` tests per kind |
| One idempotency key per intent; a retry reuses it; a new input does not | `intentKeys` tests; `ActionDialog` and dialog tests |
| An unknown outcome is never reported as failure or as "nothing was charged" | `isUnknownOutcome`; integration tests on the seat and operator dialogs |
| No floating-point money | `money()` throws on non-integers; `parseMajor`; unit tests |
| A hosted URL is https and allow-listed | `isHostedUrl` table test |
| `client_secret` never reaches state | `mClientAction` / `mPurchase` tests |
| The operator reason is 10–1000 characters and step-up precedes money actions | `validReason`, `requiresStepUp`; `ActionDialog` tests |
| Every literal message key exists | `test/unit/catalogue.test.ts` |
| Pinned contracts and generated types match | `npm run contracts:check`; CI regenerates and diffs |
| Image base tags are digest-pinned | Dockerfile; CI Hadolint |
| Source maps are not shipped | Dockerfile and the release script delete them; the smoke script fails on a `.map` |

---

## Deployment

One image per remote (`mfe-billing-tenant`, `mfe-billing-operator`): a Node builder runs `npm run build:<target>`; the runtime is `nginx-unprivileged` on port 8080 serving `dist/<target>` with `nginx/default.conf`. `remoteEntry.js` is `no-cache` with `Access-Control-Allow-Origin: *` and `Cross-Origin-Resource-Policy: cross-origin` (the shell loads it with `crossorigin` and an integrity hash); hashed chunks are immutable; a missing script is a `404`, never the SPA page (a remote has no document of its own); `/healthz` depends on nothing.

Each build writes `dist/<target>/remote-manifest-entry.json` (`entry`, `version`, `ownerDomain`, sha384 `integrity`). The deploy pipeline puts it in the environment's manifest, after the shell with the matching routes is live. Releases are tag-driven (`release.yml`): validate, build both bundles, build/scan/sign both images, tag them last, publish one GitHub release. See [`VERSIONING.md`](VERSIONING.md), [`docs/runbooks/remote-load-failure.md`](docs/runbooks/remote-load-failure.md) and the web-shell handoff.

Local development: `npm run dev:tenant` (port 5010) and `npm run dev:operator` (5011) serve `remoteEntry.js`; the shell's `config/remotes*.local.json` point at them; `npm run dev:mock` is a stand-in for the tenant routes of the three services with scripted faults.

---

## Testing strategy

rstest in happy-dom. HTTP is `mockApi` from the SDK's testing module over the **real adapters**; the SDK's `createTestPlatform` provides a signed-in session (call `startPlatform()` *before* `mockApi`: a new platform undoes the mock).

| Layer | Location | What it proves |
|---|---|---|
| Unit | `test/unit/` | Money, hosted URLs, idempotency, the tracker table, poll plans and `startPolling` with a fake clock, `canAct` and activation rules, the error alias table, operator rules, the certification file check, the text catalogues |
| Contract | `test/contract/` | Every adapter's URL shape and idempotency header against a recording client; the mappers' tolerance and what they drop |
| Integration | `test/integration/` | Real pages with real adapters over mocked HTTP: plan, usage, add-ons, seats (stale preview, unknown outcome, activating), read-only, feature-off, no-snapshot, and the operator `ActionDialog` |
| Browser | not yet | See below |

The DOM test environment's `fetch` shim drops SDK-set request headers, so the `Idempotency-Key` header itself is asserted at the SDK-client boundary in the contract tests, not on the wire in integration tests.

---

## Known gaps

Stated so nobody reads this document as a claim of completeness.

- **Coverage meets the gate in `.github/scripts/coverage-gate.mjs`** (95% overall, 90% per domain file): 98.6% statements, 95.5% branches, 98.6% functions, 99.6% lines. CI and the release workflow run `npm run test:ci`, so it is enforced. The branch margin is thin (0.5 point). The branches left uncovered are `??` fallbacks that the UI cannot reach (a second `?? []` after an emptiness check, defaults inside callbacks behind required-field validation). See `docs/audit/lld-gap-2026-12-14.md`.
- **No browser tests** (Playwright, axe, the shell-mount and deep-link cases, WS-COM-13) and no `test/a11y`.
- **Never run inside a real web-shell.** The shell work (WS-COM-1…13) is specified in the handoff and not done.
- **IAM shapes are inferred** from the spec; the three IAM reads are not in the supplied Swagger.
- **The SDK has no shared upgrade prompt**, so limit refusals from other services are not routed here (handoff §3.12).
- **The operator build has no `application/` layer** (see Source layout).
