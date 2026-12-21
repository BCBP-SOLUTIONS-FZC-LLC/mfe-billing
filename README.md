# mfe-billing

Commercial UI for the tender platform, built as **two Module Federation remotes from one repo**:

| Remote | Mounted at | Build | Dev port |
|---|---|---|---|
| `billing` (tenant) | `/t/:slug/billing/*` | `BUILD_TARGET=tenant` → `dist/tenant` | 5010 |
| `billing-operator` | `/operator/billing/*` | `BUILD_TARGET=operator` → `dist/operator` | 5011 |

Design: `docs/lld/mfe-billing-lld.md`. Build prompts: `docs/prompts/mfe-billing-implementation-prompts.md`.
Decisions: `docs/adr/`. Architecture assessment against the Frontend Architecture Constitution: `docs/architecture/constitution-assessment.md`. Metrics: `docs/observability/metrics.md`.

## Commands

```
npm run dev:tenant | dev:operator     # remote dev servers
npm run build                         # both builds, then the bundle-isolation check
npm run typecheck | lint | arch-lint  # arch-lint = dependency-cruiser layer rules
npm test                              # unit, contract and integration tests
npm run gen:api                       # regenerate src/shared/infrastructure/api/generated from contracts/
npm run contracts:check               # pinned Swagger files are intact
```

Installing needs GitHub Packages access: `NODE_AUTH_TOKEN=$(gh auth token) npm install`.

## Layout

```
src/shared/    money, idempotency, hosted-URL, errors, purchase tracker, polling, shared components
src/tenant/    tenant remote (domain, application, infrastructure, presentation, app)
src/operator/  operator remote (same layers)
```

`tenant`, `operator` and `shared` never import each other's siblings; `domain` imports nothing;
`presentation` never imports `infrastructure` at runtime. `npm run arch-lint` enforces it, and
`.github/scripts/bundle-isolation.mjs` fails the build if operator code or routes reach the tenant
bundle (or the reverse).

## Rules that must not regress

- No card data, ever. Payment is a full-page redirect to an allow-listed https host (`isHostedUrl`); no iframes, no Stripe packages (lint).
- Show an action only if the server lists it in `actions_available`. Read-only disables everything except Reactivate.
- One Idempotency-Key per intent, reused on retry; a new key only for new input. Operator writes are never resent automatically.
- Money is `{amount_minor, currency}`; the client does no money arithmetic.
- "Paid" is not "in force": the tracker waits for activation (seats / add-on limit / plan + entitlements version) before saying done.
