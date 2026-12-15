# mfe-billing — Implementation Prompts

Prompts for a coding agent to build `mfe-billing` phase by phase. Use one prompt per session, in order. Each prompt is self-contained apart from the shared preamble.

**Inputs the agent must have:**
- `docs/lld/mfe-billing-lld.md` (the design; "the LLD")
- `commercial-product-screen-spec.md` v0.2 (behaviour and copy; "the spec")
- `contracts/*/swagger.json` (pinned from `commercial_swagger.zip`)
- Sibling repos for conventions: `../mfe-admin` (toolchain, test layout, scripts), `../mfe-operator`, `../web-shell`

---

## 0. Shared preamble (prepend to every prompt)

```
You are implementing `mfe-billing`, the Commercial micro-frontend of a tender-management SaaS platform.
One repo, two Module Federation remotes: `billing` (tenant) and `billing-operator` (platform operator).

Read first, fully: docs/lld/mfe-billing-lld.md. Treat it as the source of truth for structure,
contracts and algorithms. Use the product spec for copy and behaviour; where the two differ,
the spec wins on behaviour and the LLD wins on structure. If either is silent or contradictory,
STOP and list the question instead of guessing.

Non-negotiable rules:
1. Never handle card data. No Stripe.js, no iframes. Payments are full-page redirects to a URL
   taken from a Billing response, host-checked against the allow-list (HostedUrl type).
2. Render actions only from B-P1 `actions_available` (and B-P19 `eligible`). Never infer from role+status.
3. Tenant build calls only /v1/tenants/:id/... with :id = session tenantId (adapter factory closes over it).
   Operator build calls only /v1/operator/.... Never import across src/tenant, src/operator.
   Never call /internal/* or /webhooks/*.
4. No client money arithmetic beyond Intl formatting. Amounts are {amount_minor, currency}.
5. One Idempotency-Key per user intent; reuse on retry; new only when input changes.
6. Paid is not in force: show "activating" until the activation rule passes; never offer to pay twice.
7. Server enums map to closed unions with an `unknown` fallback. Never crash on a new value.
8. Match the toolchain and conventions of ../mfe-admin (Rsbuild, rstest, eslint, dependency-cruiser,
   Tailwind 4 + daisyUI 5, SDK 1.0.0-alpha.11 pinned exactly). Do not add dependencies not in the LLD
   without saying why.
9. Do not invent SDK APIs. Verify each SDK call you use against the installed package's types.
   If it does not exist, stop and report it (LLD risk R-2).

Working method: plan briefly, implement in small commits-worth steps, write tests with the code,
run lint, arch-lint, typecheck and tests before you finish. Report: what was done, what was
verified (with command output summary), what was skipped, and open questions. Do not commit or push.
```

---

## 1. Prompt C0 — Foundation

```
[Shared preamble]

Task: implement phase C0 (LLD §3, §4, §5, §7, §8, §10.1, §19, §20, §21).

Deliver:
1. Repo scaffold matching LLD §3 layout: package.json (scripts from §4.2), tsconfig, rsbuild config with
   BUILD_TARGET=tenant|operator (federation names, exposes ./App, ports 5010/5011, separate outputs),
   rstest config, eslint config incl. the custom rules in §20.4, .dependency-cruiser.cjs enforcing
   layers and the tenant/operator/shared isolation, Dockerfile per target (nginx 8080).
2. scripts/gen-api-types.mjs and scripts/contracts.mjs (check|pin). Pin the three swagger files into
   contracts/. Generation rules per §7.1 (drop /internal/ and /webhooks/, normalise to /v1/...).
3. shared/domain: money, limits, status, purchase types, errors (alias table §14.1), idempotency (§8.4).
   Pure TypeScript, no framework imports.
4. shared/infrastructure: api client wrapper, ProblemMapper, hostedRedirect (HostedUrl brand + allow-list),
   runtime config reader.
5. shared/presentation/components: Money, LimitMeter, PlanBadge, StatusChip, ProblemPanel,
   PreviewConfirm, HostedRedirect, ActionGate, DataTable (operator-only ones may wait for C4).
6. Both App.tsx entry points (placeholder page), composition roots, TenantGate/OperatorGate, per-page
   MFEErrorBoundary, route tables from LLD §5.3 with stub pages.
7. Bundle isolation script (§4.3) and bundle budget script wired into CI config.
8. Mock server dev/mock-commercial with the happy paths and scripted faults listed in §19.2
   (can start with F1/F2 endpoints; extend per phase).
9. ADR 0001 (two remotes, TanStack Query, no Zustand).

Tests required: unit tests for every function in LLD §8.3 (use the spec §10.1 status x action x role x
readOnly matrix as a table-driven test), Money (reject floats), ProblemMapper alias table (all three
services), isHostedUrl (javascript:, userinfo, lookalike hosts, http:), idempotency-key lifecycle,
adapter-path contract test skeleton.

Done when: `npm run lint && npm run arch-lint && npx tsc --noEmit && npm run test:unit && npm run build`
pass, both remoteEntry.js files build, and the isolation script passes.
Spike to report on first: which SDK 1.0.0-alpha.11 exports from LLD §6 actually exist.
```

---

## 2. Prompt C1 — Read the bill (tenant, read-only)

```
[Shared preamble]

Task: implement phase C1 (LLD §9.1, §10.2, §11.1, §11.4, §11.5 read parts, §11.6 read, §11.8, §13).
Assumes C0 is merged.

Deliver tenant adapters and mappers for B-P1, B-P9, B-P15, B-P17, B-P24, B-P25, ENT-T1, UM-T1, P-1, P-27
(IAM shapes from the spec; hand-written fixtures, mark [P]).
Pages: PlanPage (SubscriptionCard, LimitsPanel via pure buildLimitRows, TrialPanel), UsagePage,
SeatsPage (read), InvoicesPage (payment methods, billing contact read, invoices list with URL-state
filters, infinite list, View via hosted_invoice_url with host check), HistoryPage.

Behaviours that must hold:
- Sections load independently; one failing never blanks the page.
- UM-T1 404 TENANT_NOT_METERED -> zero usage (query layer, not component).
- ENT-T1 404 NOT_FOUND -> "limits being set up", retry every 10 s up to 6 times.
- Unlimited renders the word, never infinity or a percentage.
- Tenant EffectiveSet mapper drops Entitlements `state`.
- Token limit shows "{base} plan + {addon_balance} add-on".
- Omit the "Custom" badge and workflow/tender "used" counts (COM-FE-Q6, Q8).
- manual provider and collection_paused display modes; read-only disables nothing here (no writes yet).
- B-P15 is fetched only when InvoicesPage is shown, no background refetch.

Tests: component tests for each page in every state of spec §10.1 using mockApi; contract tests
validating fixtures against generated types; a11y test per page; adapter-path test asserting every
tenant URL starts /v1/tenants/<sessionTenantId>/.
Extend the mock server for these endpoints.
Done when all checks from C0 pass plus test:integration and test:a11y for the new pages.
```

---

## 3. Prompt C2 — Buy within the subscription

```
[Shared preamble]

Task: implement phase C2 (LLD §9.2, §11.5, §11.7, §12.1, §12.2, §14.3, §14.4).

Deliver: B-P6..B-P8, B-P10, B-P11, B-P19..B-P23 adapters; commands buySeats, scheduleReduction,
cancelReduction, buyTokenAddon, createAddonPaymentSession; PreviewConfirm wiring; PurchaseTracker
(state machine from §12.1, usePolling with visibility pause, poll plans as data in domain/pollPlans.ts);
BuySeatsDialog (?buy=<n> prefill, clamps), ScheduleReductionDialog, AddOnsPage (eligibility messages,
trial cap, terms checkbox unticked on every open, accept_terms: true).

Must hold (write each as a test first):
1. Confirmed purchase shows "activating" until activationDone passes; at 2 minutes it becomes
   paid_slow and stays visible; no pay control is ever rendered after confirmed.
2. Add-on activation compares limit to L0 captured BEFORE the buy call.
3. Replay (200 + Idempotent-Replayed) after timeout yields one purchase; same key reused.
4. PREVIEW_STALE/EXPIRED: refetch, announce new amount, require another click.
5. 404 ROUTE_NOT_FOUND on B-P6/7 or B-P19-23 => feature-off state, buttons hidden, not an error.
6. requires_action: payment_session -> B-P23 -> HostedRedirect with resume token; 3ds -> unsupported_3ds
   fallback copy (COM-FE-Q2); client_secret is never stored or logged (strip in the mapper).
7. SEAT_PURCHASE_IN_PROGRESS opens the tracker for ext.purchase_id.
8. Timeout/5xx => unknown_outcome copy, never "nothing was charged"; re-read open_purchases.
9. readOnly disables controls via ActionGate.
Add the logger-redaction security test (§16). Extend the mock server with decline, 3DS, stale preview,
slow activation and feature-off faults.
Also produce (do not apply) a patch note for ../mfe-admin: UPGRADE_PATH -> /billing/seats?buy=<n>.
```

---

## 4. Prompt C3 — Change the subscription

```
[Shared preamble]

Task: implement phase C3 (LLD §11.2, §11.3, §12.3, §9.2 post-success effects).

Deliver: B-P2..B-P5, B-P12..B-P14, B-P16, B-P26 adapters/commands; ChangePlanDialog (static
plan-catalogue.ts for DISPLAY only; every confirmed amount from B-P3), downgrade blockers with fix-it
link table, StartSubscriptionPage (COM-UX-9 warning before Pay), CancelResume dialogs (reason select,
comment <= 500, consequences text incl. cancelled downgrade/reduction), UpdateCard, EditContact
(record_version, OPTIMISTIC_LOCK_CONFLICT keeps typed input), Reactivate, ReturnHandler.

Must hold:
- ReturnHandler is rendered ABOVE the router, reads checkout|payment_method|reactivation once against a
  closed enum, then clears the query with replace. Unknown params ignored; no redirect/next params.
- checkout=success polls B-P1 (5 s x 36, then 30 s while visible) until active, then calls the shell
  hand-over (stub behind a port; COM-FE-Q5 is open - report it, do not invent the shell API).
- After upgrade/conversion/reactivation: useRefreshSessionContext, then refetch ENT-T1 until version rises.
- reactivate in read-only is the only enabled control; 403 DENY_TENANT_READ_ONLY shows the support fallback.
- Hide edit_billing_contact/update_payment_method in read-only.
- cancellationLabel mapping fixed per COM-UX-13; never show operator identity/free text.
Integration tests for: trial->paid return, upgrade, downgrade with blocker, cancel/resume, reactivate,
card update return, checkout cancelled.
```

---

## 5. Prompt C4 — Operator, one tenant

```
[Shared preamble]

Task: implement phase C4 (LLD §9.3, §11.9 O6-O10, §15, §5 operator column). Operator build only.

Deliver: operator adapters (B-O1..B-O4, B-O7..B-O10, B-O13, B-O16, B-O18, ENT operator reads/writes for
overrides, trial-profile, trial-overrides, addons, shortfalls per tenant, UM-O1, UM-O4, UM-O5, IAM O-8),
TenantShell + TenantHeader (resolve via ?slug=, disable writes if unresolved), ReasonDialog,
ConflictDialog, useGuardedMutation (§9.3), step-up policy table, pages O6-O10.

Must hold:
- Operator code must not import useSessionContext/useReadOnly/useFeatureFlag/useSwitchWorkspace (lint).
- No plan/seat/cancel/add-on purchase controls anywhere (D-H1); "Open in Stripe" link instead.
- Reason 10-1000 chars on every write; money buttons repeat amount+currency; Idempotency-Key per dialog.
- 409 -> re-read with dedupe:false + ConflictDialog, never auto-resend. Timeout/5xx -> re-read, offer one
  explicit retry with the same key.
- After ENT writes poll until version rises (2 s, max 10 s).
- Refund categories restricted for add-on invoices; REFUND_EXCEEDS_PAID shows refundable_minor.
- Trial purge requires typing the slug. B-O18 404 -> "Not available in this environment".
- First 403 on a read -> environment banner (operator path not live).
- Bundle isolation script still passes (no /v1/tenants/ in operator bundle).
Tests: each write path incl. conflict and unknown outcome; step-up draft save/restore; a11y on dialogs.
```

---

## 6. Prompt C5 — Operator, platform

```
[Shared preamble]

Task: implement phase C5 (LLD §11.9 O11-O15).

Deliver: O11 shortfall queue (cursor list, lazy tenant names, PATCH with If-Match record_version,
resolutions and disposition_ref rules), O12 reconciliation (Billing and Usage runs; run ids kept in
session storage and a paste-an-id box since no list route exists - COM-FE-Q11), O13 price book/token
packs (write-only forms with strong confirmation; no read route exists), O14 certifications
(JSON file parse, 1 MiB limit, preview, submit; review/revoke by stored or pasted id; Review visible per
authorizer `review:certifications` if exposed, else server decides and 403 is explained),
O15 reports and sync health (CsvDownload via SDK client with bearer token, sanitised filename, Blob URL
revoked; UM-O6 JSON+CSV; UM-O7 drift; plan cache list/refresh).

Must hold: same operator write rules as C4; CSV and file handling per LLD §16; run/cert ids namespaced
and cleared on sign-out.
```

---

## 7. Review prompt (run after each phase, in a fresh session)

```
Review the diff for phase <Cn> of mfe-billing against docs/lld/mfe-billing-lld.md and the spec.
Do not fix; report findings ranked by severity with file:line. Check specifically:
- any card-data path, raw location.assign, or URL not from a HostedUrl
- any action rendered without actions_available, or role-inferred
- tenant id not coming from the adapter factory; any /internal/ or /webhooks/ path
- client-side money arithmetic; floats near Money
- idempotency key regenerated on retry, or reused after input change
- any path that offers payment after a confirmed purchase; "nothing was charged" on unknown outcome
- operator write without reason/Idempotency-Key, or auto-resend after 409
- client_secret, PII or tax id in logs, storage or query cache
- enum handling that would throw on an unknown value
- tests that assert implementation details instead of the behaviours listed in the phase prompt
```

---

## Usage notes

- Run phases strictly in order; C4/C5 can proceed in parallel with C1–C3 once C0 lands, since the builds are isolated.
- Keep the open questions (COM-FE-Q*) in view: Q2, Q3, Q5 and Q11 change what the agent may assume. The prompts tell the agent to stop and report rather than invent shell or backend behaviour.
- Update `contracts/` with `npm run contracts:pin` whenever a service republishes its Swagger, then re-run the contract tests.
