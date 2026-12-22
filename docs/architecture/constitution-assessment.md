# Frontend Architecture Constitution: assessment and migration (mfe-billing)

Assessment of mfe-billing against the Frontend Architecture Constitution 1.0, as of 2026-12-21. It covers the seven written outputs the constitution asks for: §1 the assessment, §2 the violations, §3 the target diagram, §4 the folder plan, §5 the dependency cleanup, §6 the roadmap and §7 the ADRs. The refactor that resolves the violations marked *fixed* is on branch `feat/observability-metrics`. Behaviour is preserved: the `./App` contracts of both remotes, the routes and the deep links are unchanged.

mfe-billing was built layered from its first commit (LLD §3), so the starting point was better than a flat repo: the layers, the dependency rules (`npm run arch-lint`) and the rules test (`test/unit/architecture/rules.test.ts`) already existed. The gaps are narrower: browser access that bypassed the layers, no use-case layer, and a handful of deliberate deviations that were never recorded.

## 1. Assessment

| Constitution section | Finding | Status |
|---|---|---|
| Domain ownership (bounded context) | Owns plan, subscription, seats, add-ons, invoices (tenant) and the operator commercial console; money, errors and the purchase state machine are domain rules here. No other domain's rules | Compliant |
| Required project structure | Two remotes in one repo: `src/{tenant,operator,shared}/` each with `app`, `application`, `domain`, `infrastructure`, `presentation` (ADR 0001, and ADR 0002 for the differences from the constitution's single tree) | Compliant, with documented differences (ADR 0002) |
| Architecture layers and dependency rules | Enforced by `.dependency-cruiser.cjs` (domain imports nothing, application imports no UI or infrastructure, presentation never imports infrastructure at runtime, tenant and operator never import each other, no cycles) and the rules test | Compliant; the rules test now also covers the SDK and browser (§5) |
| Presentation layer: no API calls, no browser storage | Presentation reached browser storage through the SDK in three places and read `window.location` in two | **Fixed** (V1, V2) |
| Application layer: use cases, no React | `application/` holds repository ports only (`ports.ts`); there are no use cases. Presentation calls the repository ports through query hooks | **Open** (V3, ADR 0003) |
| Domain layer, >90% coverage | Money, errors, purchase state machine, rules, catalogue; framework-free; every domain file above 90%, gated in CI | Compliant |
| Infrastructure layer | API adapters over the SDK `ApiClient`, mappers, generated types from the pinned Swagger, runtime configuration. Telemetry and session storage now live here too | Compliant after this change |
| Server state: TanStack Query | TanStack Query, one `QueryClient` per mount, cleared on unmount | Compliant |
| Client state: Zustand | Not used: there is no client state worth sharing across screens (dialog state is local; a purchase resume token and operator drafts go to session storage) | **Approved deviation** (ADR 0004) |
| Shared cross-MFE state from the shell | User, session context, permissions, read-only and step-up come from the SDK | Compliant |
| API access through repositories | Every call goes through `infrastructure/api` adapters implementing `application/ports`; no `fetch`, axios or XHR anywhere (the rules test forbids them) | Compliant |
| Runtime configuration | `/config/runtime.json` through the SDK; the hosted-payment allow-list is a runtime flag; no environment value in the bundle (the rules test and `bundle-isolation` check) | Compliant |
| Module Federation: runtime-configurable remotes | Both remotes are named in the shell's `/remotes/manifest.json` (SDK `loadRemote`, SRI integrity); `remote-manifest-entry.json` is produced per build | Compliant |
| Authentication centralised in the shell | SDK hooks only; no MFE-local auth; the rules test forbids token reads | Compliant |
| Shared libraries: no domain logic shared; use the platform's, do not reimplement | Platform SDK, webpack preset and ESLint plugin only; `src/shared` is inside this repo and holds no other domain's logic. An audit against the SDK found date, number and money formatting duplicated (now the SDK's, ADR 0009); everything else billing keeps has no SDK counterpart | Compliant after this change |
| Design system | `platform-design-system` does not exist yet; the remotes use the shell's master CSS (Tailwind tokens and component classes owned by web-shell) | **Interim** (ADR 0005) |
| Observability | Error boundaries per route (`MFEErrorBoundary`), SDK logging and tracing, Tier 3 metrics under the Observability Standard (`docs/observability/metrics.md`); the shell owns the provider and the OTLP export | Compliant (ADR 0006) |
| Accessibility (WCAG 2.1 AA) | axe-core over every page state in Chromium and WebKit (light and dark, 360 px) | Compliant |
| Security | CSP-compatible (no inline script), no card data (lint and test), hosted-URL allow-list, no tokens, no `dangerouslySetInnerHTML` (rules test) | Compliant |
| Internationalization | Every string through `useMsg` over the SDK i18n; a syntax-tree test fails on any literal word in JSX | Compliant (ADR 0007: the SDK, not i18next) |
| Testing: Vitest, React Testing Library | rstest (the workspace toolchain), React Testing Library, coverage gated at 95% overall | **Approved deviation** (ADR 0008) |
| Testing: contract tests | `contracts:check` (pinned Swagger), adapter and mapper tests against the generated types, `mock-vs-swagger` | Compliant |
| Testing: Playwright e2e | Browser journeys and axe in three engines; a CI job gates the image push | Compliant |
| Deployment: S3 + CloudFront, build once | Build once, runtime config; the image is nginx today; the CloudFront layout is the platform's open item | Compliant on build once; hosting open |
| Repository standards | Builds, tests and deploys independently; named `mfe-billing`, not `<domain>-ui` | Compliant |

## 2. Violations

| # | Violation | Severity | Resolution |
|---|---|---|---|
| V1 | Presentation used browser storage through the SDK: `ActionDialog` (operator drafts), `useStoredIds` (operator ids) and, through `shared/lib/resume`, the purchase tracker and return handler | High | **Fixed.** `shared/application/sessionStore` (port, in-memory default) and `shared/infrastructure/storage/sessionStore` (SDK implementation); each remote's `App` wires it |
| V2 | Presentation read `window.location` (`PlanPage` for `?change`; the route guard for its reset key) | Medium | **Fixed.** `useSearchParams` and `useLocation` |
| V3 | No application layer of use cases: query and mutation hooks in presentation call repository ports directly, and a few flows keep their orchestration in components (the purchase tracker's two-stage wait, the operator dialog's outcome handling) | High | **Open**: ADR 0003 and roadmap phase 2. Not done in this change: it touches every page |
| V4 | The new metrics were first written in one `shared/lib` module, called from presentation, and put the operator's vocabulary in the tenant bundle (`bundle-isolation` caught it) | Medium | **Fixed.** Ports: `shared/application/telemetry` (API calls), `tenant/application/telemetry` (purchases), `operator/application/telemetry` (writes). SDK implementations: `shared/infrastructure/telemetry` (machinery and API metrics) and one per remote; each `App` wires its own |
| V5 | `src/shared` mixes technical kinds: `lib/` holds browser-touching helpers (`hostedRedirect`, `polling`, `i18n`) beside pure ones (`resume` logic) | Low | Partly fixed (storage and telemetry moved out). The rest is roadmap phase 3 |
| V6 | Zustand not used | Low | Approved deviation (ADR 0004) |
| V7 | No `platform-design-system` components | Low | Interim (ADR 0005); depends on the platform |
| V8 | Vitest not used | Low | Approved deviation (ADR 0008) |
| V9 | i18next not used | Low | Approved deviation (ADR 0007): the SDK i18n is the platform framework |
| V10 | The constitution's single `src/` tree does not fit two remotes in one repo | Low | Recorded (ADR 0001, ADR 0002) |
| V12 | Display formatting reimplemented over `Intl` and `toLocale*String` (about 20 sites and a currency formatter in the domain) instead of the SDK's `formatDate`, `formatNumber`, `formatMoney` | Medium | **Fixed** (ADR 0009): `shared/presentation/format.ts`, and a rule in the architecture test |
| V11 | `redirectToProvider` (`window.location.assign`) is called from presentation | Low | Accepted: one audited sink behind an allow-list, tested as the only location sink (ADR 0002). Moving it behind a port is phase 3 |

## 3. Target architecture

```mermaid
flowchart LR
  subgraph Host["web-shell (host) and platform SDK"]
    SH["manifest, router, auth, session, runtime config, telemetry export"]
  end
  APP["app (composition root)<br/>App.tsx, routes, providers"] --> PRES["presentation<br/>pages, widgets, features, components"]
  PRES --> APPL["application<br/>ports, use cases, telemetry and session-store ports"]
  APPL --> DOM["domain<br/>money, errors, purchase rules, catalogue"]
  INFRA["infrastructure<br/>API adapters, mappers, session store, metrics, configuration"] -. implements .-> APPL
  APP --> INFRA
  INFRA --> SH
  SH --> APP
  SHARED["shared (inside the repo)<br/>used by tenant and operator; imports neither"] -.-> PRES
```

In words: `app` wires `infrastructure` into `presentation` once; `presentation` asks `application` ports; `application` and `presentation` depend on `domain`; `domain` depends on nothing; `shared` never imports `tenant` or `operator`; and the two remotes never import each other.

## 4. Folder restructuring

The structure already follows the constitution's layers per remote. This change adds the missing places for browser-facing code:

| Before | After |
|---|---|
| `src/shared/lib/telemetry.ts` (first draft of the metrics, called from presentation) | Ports: `src/{shared,tenant,operator}/application/telemetry.ts`. SDK implementations: `src/shared/infrastructure/telemetry/metrics.ts` (machinery, API metrics), `src/tenant/infrastructure/telemetry/metrics.ts`, `src/operator/infrastructure/telemetry/metrics.ts` |
| `storage('billing' \| 'billing-operator', ...)` called from `shared/lib/resume`, `operator/presentation/features/storedIds` and `operator/presentation/components/ActionDialog` | Port: `src/shared/application/sessionStore.ts`. SDK implementation: `src/shared/infrastructure/storage/sessionStore.ts` |
| `window.location` in `PlanPage` and the route guard | The router's `useSearchParams` and `useLocation` |

Planned, not done (roadmap): `src/{tenant,operator}/application/use-cases/` (and `commands/`, `queries/`), `src/shared/{hooks,utilities}` in place of `shared/lib`, and `shared/infrastructure/navigation` for the provider redirect.

## 5. Dependency cleanup

| From → to (before) | Now |
|---|---|
| `PurchaseTracker`, `ActionDialog`, `scope.ts` → `shared/lib/telemetry` (SDK metrics) | → the remote's `application/telemetry` port; its `App` → its `infrastructure/telemetry` |
| `ActionDialog`, `storedIds`, `resume` → SDK `storage()` | → `shared/application/sessionStore` (port); `App` → `infrastructure/storage` |
| `PlanPage`, the route guard → `window.location` | → React Router hooks |

Guards that keep it clean (all in CI):
- `npm run arch-lint` (`.dependency-cruiser.cjs`): the layer allow-list, no cross-remote imports, no cycles, no Stripe or alternative HTTP libraries.
- `test/unit/architecture/rules.test.ts`, now with the constitution's layer rules: presentation imports no SDK storage, metrics, tracing, logging, http, auth or config module and reads no `window.location` or `history`; application and domain import no React, router, TanStack or SDK and touch no browser API; only each remote's `App` wires the metrics and storage implementations.
- `test/unit/metrics`: the metrics against the Observability Standard.
- `.github/scripts/coverage-gate.mjs`: 95% overall and every domain file above 90%.

## 6. Migration roadmap

| Phase | Work | Status |
|---|---|---|
| 1 | Telemetry and session-store ports with infrastructure implementations; no browser storage or location in presentation; layer rules in the architecture test; this assessment and the ADRs | **Done** (this branch) |
| 2 | Use cases (`application/use-cases`, classes with `execute()`) for the flows that hold business orchestration: the purchase tracker's wait and activation, change plan and cancel (preview, confirm, stale preview), buy seats and add-ons, the operator write with its outcome handling. Query hooks stay, calling use cases. One flow per PR, tested at the use case without React | Next |
| 3 | `shared/lib` split into `shared/hooks`, `shared/utilities` and infrastructure (`navigation` for `redirectToProvider`); rename for the constitution's `shared/{ui,hooks,types,constants,utilities}` | After 2 |
| 4 | Zustand only if client state appears that two screens share (ADR 0004) | On trigger |
| 5 | Replace the shell's master-CSS components with `platform-design-system` ones when it ships (ADR 0005) | When published |
| 6 | S3 + CloudFront under `/remotes/billing/<version>/` and `/remotes/billing-operator/<version>/`; the manifest entries come from `remote-manifest-entry.json` | Platform deployment |

## 7. Architecture decision records

[`docs/adr/`](../adr/README.md): 0001 two remotes, one repo (existing), 0002 layered structure per remote, 0003 use cases, 0004 client state, 0005 design system, 0006 observability, 0007 localization, 0008 test tooling, 0009 use the SDK, do not reimplement it.
