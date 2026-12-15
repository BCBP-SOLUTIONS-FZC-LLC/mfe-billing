# mock-commercial

Local stand-in for the tenant routes of Billing, Entitlements and Usage & Metering (LLD §19.2).
`npm run dev:mock` listens on `http://localhost:8090/api/v1/tenants/:id/…`.

Eight tenants, by id or slug, each with its own plan, seats, usage, invoices, history and payment methods (`tenants.mjs`; the
identities are in `operator.mjs`): `acme` (pro, healthy), `globex` and `hooli` (trials that never bought, the latter
ends in 2 days), `initech` (enterprise, yearly, 240 seats), `umbrella` (past due), `stark` (enterprise, extra token
add-on balance), `wayne` (cancelled) and `soylent` (starter, near its token limit). An unknown id answers with ACME's data.
State is per tenant, so a purchase for one does not change another. `test/contract/mock-tenants.test.ts` keeps them
different and consistent.

It is a development aid, not a contract: the pinned Swagger files under `contracts/` are the contract.
A purchase is confirmed 6 s after it is created and in force 4 s later (by time, not by reads), so the purchase tracker's
"processing" → "activating" → "done" path is visible. Faults (`x-mock-fault` header or `MOCK_FAULT`):
`token-packs-off`, `not-metered`, `no-entitlements`, `preview-stale`, `timeout`, `server-error`,
`past-due`, `cancelled`, `read-only`.

Operator routes (`/api/v1/operator/...`, in `operator.mjs`) are mocked too, with two tenants (`acme`, `globex`), open and
resolved shortfalls, invoices in several states, entitlement overrides and add-ons, trial profile, certifications, plans,
usage with corrections and sync drift, and reconciliation runs that complete about 4 s after they start. Writes need a
reason of at least three characters (422 otherwise) and change the in-memory state; restart the mock to reset it.
`test/contract/mock-operator.test.ts` drives every operator adapter call into these routes, so a route added to
`src/operator/infrastructure/api/ops.ts` without a mock fails that test.
