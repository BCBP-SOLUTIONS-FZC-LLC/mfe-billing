# web-shell Handoff: Commercial (Billing) Remotes

| Field | Value |
|---|---|
| Repo | `xpertpms/web-shell` (v0.6.0, SDK `1.0.0-alpha.11`) |
| Purpose | What the shell team must change so the two Commercial remotes built by `mfe-billing` (`billing` for tenants, `billing-operator` for platform operators) mount, appear in navigation, receive the provider return URLs, and so the shell's banners point at them |
| Date | 14 December 2026 |
| Items | Spec §4.6 `WS-COM-1` … `WS-COM-13` (spec: `commercial-product-screen-spec.md`) |
| Companions | `docs/lld/mfe-billing-lld.md` (§4, §6, §17), `docs/prompts/mfe-billing-implementation-prompts.md`; in the shell repo `docs/operator-deployment.md`, `docs/adr/0002-no-tanstack-query-or-zustand-in-the-shell.md` |
| Built from | Spec §4, §4.5, §4.6, §9.4; shell `App.tsx`, `OperatorApp.tsx`, `permissions.ts`, `operatorPermissions.ts`, `workspaceBanners.ts`, `WorkspaceBanners.tsx`, `loadWorkspaceStatus.ts`, `infrastructure/api/iam.ts`, `bootstrap.tsx`, `navigator.ts`, `config/`, `nginx/`, `test/browser/`; SDK `1.0.0-alpha.11` `rememberWorkspace`, `chooseWorkspace`, `slugFromPath`; the two remotes' own build output |
| Not verified | The remotes have **not** been mounted in a running shell. Not read: `ShellRoot.tsx`, `sessionScreens.tsx`, the remaining `bootstrap.tsx`, `AppSidebar.tsx` internals, the SDK `/react` provider. File names point where the change most likely lands; confirm while editing |

---

## 1. Summary

The remotes are built and the shell can load them as soon as it lists them. What is missing is entirely shell-side wiring plus four small decisions. Reading the shell changed three of the thirteen items from what the spec assumed:

| Item | Spec assumed | What the shell code shows |
|---|---|---|
| WS-COM-4 (return URLs without `/t/<slug>`) | The shell must forward `/billing?…` to `/t/<slug>/billing?…` | **The SDK already does this.** `rememberWorkspace` rewrites any path without a slug to `/t/<slug><path>` and keeps `search` and `hash` (SDK `auth/workspace`, `history.replaceState(…, path + loc.search + loc.hash)`). The item reduces to: the route exists (WS-COM-1), the user is signed in to the right workspace, and tests lock the behaviour. See §3.4 for the one real gap |
| WS-COM-7, WS-COM-9 (banner actions) | Add an action to existing banners | `WorkspaceBanners.tsx` says "Information only … none is a button here" and has no link support. These two items **introduce the first links in the banners**; the component, its prop type and the tests change |
| WS-COM-12 (shared upgrade prompt) | "The shell's `showUpgradePrompt` (v0.2 §12.5) or its SDK equivalent" | **Neither exists.** The only upgrade prompt is `mfe-admin/src/presentation/pages/users/UpgradePrompt.tsx`, local to that remote. This is an SDK (`platform-reactcommon`) item, not a shell change. See §3.12 |

One value in the spec is wrong and needs a decision before anything is published: `ownerDomain: "commercial"` is not in the SDK's domain registry (`iam`, `workflow`, `billing`, `tender_management`, `notifications`, `documents`, `bff`, `portal`); the manifest is refused. Both remotes currently build with `ownerDomain: "billing"`. See §6, D-1.

## 2. What the shell team ships

One shell release, **v0.7.0** (a minor bump: new remotes, routes, permissions and banner kinds; see `VERSIONING.md`), with a `CHANGELOG.md` entry under `[Unreleased]` for each item group, as `changelog-check.yml` requires.

| Group | Items | Deployment |
|---|---|---|
| Tenant remote | WS-COM-1, 2, 3, 4, 7, 8, 9 | tenant |
| Operator remote | WS-COM-5, 6 | operator |
| Hosting | WS-COM-10 (11 is a no-op) | both |
| Tests | WS-COM-13, and the unit tests named per item | both |
| Not the shell | WS-COM-12 | SDK |

## 3. Required changes

Each item: where it lands, what to write, what proves it. Names of the remotes in the manifest are fixed by the builds: **`billing`** and **`billing-operator`**.

### 3.1 WS-COM-1: mount `billing` (tenant)

`src/app/routes/App.tsx`:

```ts
/** The remote that renders the commercial pages (mfe-billing), as named in /remotes/manifest.json. */
export const BILLING_REMOTE = 'billing'

function Billing() {
  useRouteTemplate('/t/:slug/billing')
  const text = useShellText()
  return <RemoteBoundary remote={BILLING_REMOTE} module="./App" fallback={<Loading>{text('app.loadingBilling')}</Loading>} />
}
```

and in `<Routes>`: `<Route path="/billing/*" element={<Billing />} />` next to `/admin/*`. Add `"app.loadingBilling": "Loading billing…"` to `src/shared/i18n/en.json`.

The remote takes **no props** and runs its own router under the shell's basename (`/t/<slug>`), so the shell mounts it exactly as it mounts `admin`.

The remote's own routes (these are what the sidebar links to): `/billing` (Plan), `/billing/usage`, `/billing/seats`, `/billing/add-ons`, `/billing/invoices`, `/billing/history`, `/billing/upgrade`. Anything else under `/billing/*` redirects to `/billing` inside the remote.

**Proof:** a route test that `/t/acme/billing/usage` renders `RemoteBoundary` for `billing` (as the existing section tests do for `admin`).

### 3.2 WS-COM-2: the "Plan & Billing" sidebar entry

`App.tsx` (`Frame`), plus `en.json`.

Follow the Admin sub-menu pattern (`adminLink()`), not the `SECTIONS` array, because the entry is permission-gated:

```ts
const mayReadBilling = useHasPermission(BILLING_ENTRY.action, BILLING_ENTRY.resource)
const billingLink = (): FrameLink => ({
  ...link(BILLING_REMOTE, '/billing', 'app.frame.billing'),
  children: [
    ['plan', '/billing', 'app.frame.billing.plan'], ['usage', '/billing/usage', 'app.frame.billing.usage'],
    ['seats', '/billing/seats', 'app.frame.billing.seats'], ['addons', '/billing/add-ons', 'app.frame.billing.addons'],
    ['invoices', '/billing/invoices', 'app.frame.billing.invoices'], ['history', '/billing/history', 'app.frame.billing.history'],
  ].map(([id, to, label]) => {
    const item = link(`${BILLING_REMOTE}.${id}`, to, label)
    // "Plan" is /billing itself: current only on that exact path, so it is not lit on every sub-page.
    return { ...item, current: id === 'plan' ? pathname === '/billing' : pathname === to || pathname.startsWith(`${to}/`) }
  }),
})
```

Pass it as a new `billing` prop of `AppSidebar` (as `admin` is), shown when `mayReadBilling && remotes.has(BILLING_REMOTE)`. `remotes` already drops a remote the tenant's flags kill (`remote.billing.disabled`), so the entry disappears with the remote.

Keys: `app.frame.billing` = "Plan & Billing"; `.plan` Plan, `.usage` Usage, `.seats` Seats, `.addons` Add-ons, `.invoices` Invoices, `.history` History.

Note for the placement: the spec shows Invoices to `download:invoices`; both permissions are held by exactly the same roles today (§3.3), so one gate is enough. If Finance ever splits them, the Invoices child gets its own `useHasPermission`.

**Proof:** `platform-misc.test.tsx`-style test: a `tenant_admin` sees the entry, a `member` does not, and the entry is absent when the manifest lacks `billing`.

### 3.3 WS-COM-3: tenant permissions

`src/domain/rules/permissions.ts`. Add six UI permissions (the SDK `roleMapAuthorizer` accepts one colon only):

| Permission | Roles |
|---|---|
| `read:billing` | `tenant_admin`, `tenant_owner` |
| `download:invoices` | `tenant_admin`, `tenant_owner` |
| `manage:subscription` | `tenant_admin`, `tenant_owner` |
| `change:plan` | `tenant_owner` |
| `cancel:subscription` | `tenant_owner` |
| `manage:payment-method` | `tenant_owner` |

```ts
const BILLING_ADMIN: readonly Permission[] = ['read:billing', 'download:invoices', 'manage:subscription']
const BILLING_OWNER: readonly Permission[] = ['change:plan', 'cancel:subscription', 'manage:payment-method']
// TENANT_ADMIN gets BILLING_ADMIN; TENANT_OWNER = [...TENANT_ADMIN, ..., ...BILLING_OWNER]
export const BILLING_ENTRY = { action: 'read', resource: 'billing' } as const
```

**The one trap:** `ADMIN_PERMISSIONS = TENANT_OWNER.filter(p => !TENDER_ADMIN.includes(p) && !WORKFLOW_ADMIN.includes(p))` is computed by subtraction. Without a change, all six new permissions would land in `ADMIN_PERMISSIONS` and `mfe-admin` would treat them as IAM admin grants. Subtract `BILLING_ADMIN` and `BILLING_OWNER` in that filter, as `WORKFLOW_ADMIN` is. `ADMIN_ENTRY` (`manage:members`) is unaffected.

Add a header comment in the file's existing style: these mirror Billing's permissions (`commercial.billing.view` etc.); Billing's AuthZ decides every call; the map is a UI hint.

**Proof:** a unit test that asserts the table above exactly (every role × every permission), and that none of the six is in `ADMIN_PERMISSIONS`. `mfe-billing` ships the same matrix as `test/unit/rules.test.ts` for its own gating; the two must agree.

### 3.4 WS-COM-4: Billing's slug-free return URLs

Billing builds every provider return URL as `TENANT_APP_BASE_URL + "/billing?<param>=<success|cancelled>"` (BIL-API-5): `?checkout=`, `?payment_method=`, `?reactivation=`. There is no `/t/<slug>` in it, and the add-on return carries no query at all (COM-FE-Q3).

**What already works.** A signed-in or silently restored session at `https://app/billing?checkout=success`: `chooseWorkspace` takes the cached workspace (no slug in the path), P-35 loads, `rememberWorkspace` moves the URL to `/t/<slug>/billing?checkout=success` with the query and hash intact, and the router mounts the `billing` route. A signed-out user is sent to sign in with the current page as `returnUrl` (the SDK default; `bootstrap.tsx` says so) and lands on the same URL afterwards. The remote's `ReturnHandler` then reads the query once and clears it.

So the shell work for this item is **the route (WS-COM-1) and tests**, not a forwarding router.

**The one real gap.** Without a slug the shell must guess the workspace from the browser's cache. It picks "the most recent cached one". A person who belongs to two workspaces, or who pays from a browser that never signed in to that tenant, can land on the wrong one. The mismatch is caught only by P-35's `tenant_id` against the page's workspace; it does not know which tenant the *purchase* was for. Two ways to close it, and either is outside the shell:

1. Billing adds the slug to the return URL (COM-FE-Q3, option b): `TENANT_APP_BASE_URL/t/<slug>/billing?…`. Then the path carries the workspace and `chooseWorkspace` uses it. Smallest change, and it removes the guess. **Recommended.**
2. Keep slug-free URLs and accept the guess; the remote shows the tenant's real state after return, so a wrong workspace shows "no purchase", never someone else's data.

Until Billing decides, the shell tests (§5) cover the cached-workspace case only.

**Proof:** browser test (below, WS-COM-13): open `/billing?checkout=success` with a saved workspace → URL becomes `/t/acme/billing?checkout=success`, the remote is mounted, no reload loop. And: the same URL signed out → sign-in → back on `/t/acme/billing?checkout=success`.

### 3.5 WS-COM-5: mount `billing-operator` (operator deployment)

`src/app/routes/OperatorApp.tsx`. The operator deployment today renders one remote at `/operator/*`. Add a second, more specific route **before** it:

```ts
export const OPERATOR_BILLING_REMOTE = 'billing-operator'

function OperatorBilling() {
  useRouteTemplate('/operator/billing')
  const text = useShellText()
  return <RemoteBoundary remote={OPERATOR_BILLING_REMOTE} module="./App" fallback={<Loading>{text('app.loadingBilling')}</Loading>} />
}
// <Route path="/operator/billing/*" element={<OperatorBilling />} />
// <Route path="/operator/*" element={<Operator />} />
```

React Router ranks the static `/operator/billing/*` above `/operator/*`, so order is not load-bearing, but keep it first for the reader. The `operator` remote runs its own router under `/operator`; it never sees `/operator/billing/…` because the shell picks the route first. **Confirm this with the `mfe-operator` owner**: if its router has a catch-all that redirects unknown paths, it must not run for these URLs (it should not, since the remote is not mounted).

Both remotes use the same frame attribute: the shell already sets `html[data-shell-frame="operator"]` while the operator frame is mounted (`SHELL_FRAME_ATTR`), and `billing-operator` draws no frame of its own when it is set.

**Proof:** route test `/operator/billing/shortfalls` → `billing-operator` mounted, `operator` not; `/operator/tenants` → `operator` mounted.

### 3.6 WS-COM-6: operator sidebar

`OperatorApp.tsx` (`OPERATOR_SECTIONS`), `en.json`.

Add five entries after Plans: Shortfalls `/operator/billing/shortfalls`, Reconciliation `/operator/billing/reconciliation`, Price book `/operator/billing/price-book`, Certifications `/operator/billing/certifications`, Reports `/operator/billing/reports`. Keys `app.frame.operator.shortfalls` etc. Per-tenant Commercial pages are **not** in the sidebar; they are reached from a tenant (§7, item X-2).

Two details in this file need care:

- `within(pathname, '/operator')` marks the parent "Operator" menu current. `/operator/billing/…` is under `/operator`, so the parent stays highlighted correctly, but check that the existing special case `s.id === 'operator.tenants' && pathname === '/operator'` still lights only Tenants on the bare path.
- Consider a sub-heading ("Commercial") to separate the five from the IAM four. `FrameLink` has `children` but this file builds a flat list; if grouping needs `AppSidebar` support, ship the flat list now and group later.

Show the entries only when `billing-operator` is in the manifest, as the tenant entry does.

**Proof:** unit test: with the remote served, the five links exist with these hrefs and the current-page logic lights exactly one.

### 3.7 WS-COM-7: past-due banner action

`workspaceBanners.ts` is pure and stays pure; the change is in the widget.

- `WorkspaceBanners.tsx`: its doc comment ("information only … none is a button here") becomes false. Update it, and widen the banner prop type so a banner can carry `action?: { label: ShellKey; to: string }`.
- For `past-due`, `to` is `/billing/invoices#payment` under the workspace basename. Render it as an `<a href>` (with the basename) and a click that goes through the shell's router, **not** a hard `window.location` change, so the sidebar and session survive. The `Frame` already builds hrefs as `${basename ?? ''}${to}`; do the same.
- Show the action only when the viewer holds `manage:payment-method` (owner), as the banner's audience already is the owner. If the `billing` remote is not in the manifest, show the old text-only banner: never a link to a remote that is not served.
- New key `app.banner.pastDue.action` = "Update payment method". The existing `app.banner.pastDue` text stays.

**Proof:** widget test: owner + remote served → link with the right `href`; owner + remote missing → no link; the banner's contrast and CSP browser case still pass (`shell.spec.ts` "Workspace banner").

### 3.8 WS-COM-9: seats-full banner action

Same mechanism as §3.7. `seats-full` gets "Buy seats" → `/billing/seats?buy=1`, shown only when the viewer holds `manage:subscription` and `billing` is served. (`manage:subscription` is held by owner and admin; the banner audience is already owner and admin.) Key `app.banner.seatsFull.action` = "Buy seats".

`?buy=1` is the value the remote reads to open the buy dialog; the remote clamps it and falls back to the seats page if it cannot parse it.

**Proof:** as §3.7.

### 3.9 WS-COM-8: quota banner

The largest item. Spec: after P-1/P-27 and on window focus (at most every 5 minutes) read UM-T1; show "LLM tokens 80 % used" (`warning`, dismissible) or "LLM token quota reached — Buy tokens or upgrade" (`exceeded`). Audience: owner and tenant admin. Ignore `404 TENANT_NOT_METERED` and `503`.

Where it lands, following the shell's layers (a thin domain, `src/domain/*` imports no SDK):

| Layer | File | Change |
|---|---|---|
| domain/repositories | `workspaceStatus.ts` | a `UsageSource { tokens(tenantId, signal): Promise<TokenQuota \| undefined> }`; `TokenQuota = { status: 'ok' \| 'warning' \| 'exceeded' \| 'unlimited'; resetsAt?: string }` |
| infrastructure/api | `iam.ts` (or a sibling `usage.ts`; it is not IAM) | `GET /v1/tenants/:id/usage` via `createApiClient({ mfe: 'web-shell' })`; map `resources.llm_tokens.status` (ignore `unlimited` and unknown values → no banner); treat `404 TENANT_NOT_METERED` and `5xx`/network as "no banner", reported once like the other two reads |
| application | `loadWorkspaceStatus.ts` | third settled read, only `when o.quota` (owner or manager); same `settle()` so a failure never blocks the banners |
| domain/rules | `workspaceBanners.ts` | a new kind `{ kind: 'quota'; level: 'warning' \| 'exceeded' }`; audience is `who.manager`; `exceeded` ranks above `warning`; order: after `seats-full` |
| presentation | `WorkspaceBanners.tsx`, `en.json` | text and action link: `warning` is dismissible and links to `/billing/add-ons` for owner (who may buy) or `/billing` for admin; `exceeded` is not dismissible; keys `app.banner.quota.warning`, `.exceeded`, `.action.buy`, `.action.plan` |
| bootstrap | `bootstrap.tsx` | call it where P-1/P-27 are called; refresh on window focus **throttled to 5 minutes**. The shell has no TanStack Query (ADR 0002): use a timestamp and the existing focus listener |

Rules to keep:

- Dismissal of the `warning` banner is per browser session and per billing period: key it on the usage period start, so it returns next month. Use the SDK's `storage()` (not `localStorage` directly).
- Never show a percentage the shell computed. The banner reads `status` from the service and shows no number it did not get (the spec's "80 %" is the *threshold's* name, not a computed value).
- A tenant with a trial plan or `unlimited` shows nothing.
- Members (no `manage:members`) never read UM-T1 (the route's role check would refuse them anyway); they learn of exhaustion at the point of use (`429 quota_exhausted`).

**Open question** (§6, D-3): the gateway route for tenant UM-T1 needs the shell's `web-shell` client identity allowed for `tenant_admin`. It is the same route `mfe-billing` calls, so if it works there it works here; confirm.

**Proof:** `workspace-status.test.ts` (data layer: 404 `TENANT_NOT_METERED`, 503, network, unknown status) and `workspaceBanners` table tests (status × role × dismissed); the browser banner case with a mocked UM-T1.

### 3.10 WS-COM-10: manifests and hosting

| Where | Change |
|---|---|
| `config/remotes.local.json` | `"billing": { "entry": "http://localhost:5010/remoteEntry.js", "version": "local", "ownerDomain": "billing" }` |
| `config/remotes.operator.local.json` | `"billing-operator": { "entry": "http://localhost:5011/remoteEntry.js", "version": "local", "ownerDomain": "billing" }` next to `operator` |
| tenant deployment manifest (deployed, not in repo) | adds `billing` with its `integrity` (sha384) from `dist/tenant/remote-manifest-entry.json` |
| operator deployment manifest | lists `operator` **and** `billing-operator` (integrity from `dist/operator/remote-manifest-entry.json`) |
| `remotes.allowedOrigins` (each deployment's `runtime.json`) | add the `mfe-billing` origin(s): the tenant remote's origin in the tenant deployment; the operator remote's origin in the operator deployment. A remote on an origin not listed is refused |
| nginx / ingress | `/remotes/billing/` → the tenant image, `/remotes/billing-operator/` → the operator image (as `/remotes/admin/` today). The two remotes are separate images so the tenant origin never serves operator code |
| `docs/operator-deployment.md` | the table "What the deployment needs" lists `operator` only: add `billing-operator`, its origin in `allowedOrigins` and the nginx location; the local-dev section lists the second port |
| `docs/README.md`, `README.md` | list the two remotes |

`ownerDomain` is the open decision D-1; use `billing` until it is answered. The value is taken from the build's `remote-manifest-entry.json`, not retyped.

**Proof:** `test/browser/README.md` documents how a built remote is served under `/remotes/<name>/<version>/` (the `REMOTE_DIST`-style variables); add the two with the same expectation that the manifest key equals the build's name.

### 3.11 WS-COM-11: CSP

**No change.** Payment goes by full-page redirect to Stripe's own host (`location.assign` to an allow-listed https URL); no script, frame or connection to Stripe is made from the page. The tenant CSP stays as it is. `nginx/default.conf` sends `Permissions-Policy: payment=()`, which only disables the in-page Payment Request API, so it does not affect a redirect either.

This holds only while 3-D Secure is completed on Stripe's hosted page (COM-FE-Q2 option a), which is what `mfe-billing` implements. If Q2 is ever decided as "in the page" (option b) the CSP would need `script-src https://js.stripe.com`, `frame-src https://js.stripe.com https://hooks.stripe.com`, `connect-src https://api.stripe.com`, and `payment=(self)`, and `mfe-billing` would need new code; do not add them speculatively.

### 3.12 WS-COM-12: a shared upgrade prompt for every limit refusal

**Not a shell change as the spec words it.** There is no `showUpgradePrompt` in the shell, and the SDK exports none. The only one is local to `mfe-admin` (`UpgradePrompt.tsx`, used by the Users page for `seat_limit_reached`).

What the product needs is one component that recognises the refusals in spec §9.4 (`seat_limit_reached`, `PLAN_QUOTA_EXCEEDED`, `tender_limit_reached`, `quota_exhausted`, Envoy 429, in both error formats: `gincommon.ErrorResponse` and RFC 9457 with `code` or `errorCode`) and offers the right next step by role. Because every remote needs it and each already imports the SDK, it belongs in **`platform-reactcommon`**, with the mapping in one table. Until it ships:

- `mfe-billing` does not render refusals from other services; it is the destination.
- `mfe-admin` keeps its local prompt; change its link to `/billing/seats?buy=<n>` (§7, item X-1).
- Ask the SDK owners for the item; record it in the SDK's handoff list rather than here.

### 3.13 WS-COM-13: browser contract tests

`test/browser/` is a real-browser suite (Chromium, Firefox, WebKit) under the production CSP, with a stubbed or real remote build served under `/remotes/<name>/<version>/`. Add `billing.spec.ts` (tenant) and extend `operator.spec.ts`:

| Case | Asserts |
|---|---|
| Mount | after sign-in, `/t/acme/billing/usage` loads the remote's entry (with its integrity, through Trusted Types), the page renders, no CSP violation |
| Deep link survives sign-in | signed out → `/t/acme/billing/seats?buy=2` → sign-in → same URL, query intact |
| Reload | a reload on `/t/acme/billing/invoices` restores silently to the same URL |
| Slug-free return | saved workspace + `/billing?checkout=success` → `/t/acme/billing?checkout=success` with the remote mounted |
| Operator mount | operator deployment: `/operator/billing/shortfalls` mounts `billing-operator`; `/operator/tenants` still mounts `operator`; `data-shell-frame="operator"` is set |
| Navigation | the sidebar's Plan & Billing sub-menu marks exactly one child current |
| No cross-origin leak | the tenant page makes no request to `/api/v1/operator/*` (the remote's bundle must not contain it; `mfe-billing`'s CI checks the bundle, this checks the traffic) |

`mfe-billing` builds a real `dist/tenant` and `dist/operator` with `remote-manifest-entry.json`; point the suite at them the way `REMOTE_DIST` does for the dashboard.

## 4. Order

1. **PR A: plumbing** (WS-COM-3, 1, 10 tenant side, 4's tests): permissions, the route, local manifest, loading text. Mergeable with the `billing` entry absent from the deployed manifest; nothing changes for users until a manifest lists it.
2. **PR B: tenant navigation and banners** (WS-COM-2, 7, 9): sidebar entry, banner actions.
3. **PR C: quota banner** (WS-COM-8): data layer, rule, widget. Independent of A/B except for the `/billing` link target.
4. **PR D: operator** (WS-COM-5, 6, 10 operator side): second remote, sidebar, operator manifest and docs.
5. **PR E: browser tests** (WS-COM-13), landing with A or after D, but before the manifest in any real environment lists the remotes.

Ship to an environment by adding the remotes to **its manifest last**, after the shell with the routes is deployed: as read from `servedRemotes()` in `bootstrap.tsx`, a manifest entry for a remote the shell has no route for only adds a sidebar link, while a route to an unlisted remote cannot load it and shows the remote-error screen. Inferred from the code, not run: the browser suite should confirm both.

## 5. Repo rules that constrain this work

- Layering (`test/unit/layer-rules.test.ts`, `arch-lint`): domain files import no SDK and no other layer; the usage read is infrastructure, its use is application, the rule is domain.
- No TanStack Query or Zustand in the shell (ADR 0002): the focus-throttled quota read is a timestamp and a listener.
- Shell-local UI until the platform design system (ADR 0006): the banner actions are plain anchors styled like the existing banner, not a shared Button.
- Unit tests at the repository root under `test/` (ADR 0008).
- Every PR that touches `src/`, `package.json`, `config/` or the image needs a `CHANGELOG.md` `[Unreleased]` entry, newest first, typed and dated.
- Text through `useShellText` and `en.json`; the shell's text catalogue test fails on a missing key.
- The coverage gate (`docs/runbook-coverage-gate.md`) applies: the new banner and permission code needs tests, not exemptions.

## 6. Decisions needed

| # | Decision | Owner | My recommendation |
|---|---|---|---|
| D-1 | `ownerDomain` for both remotes. The spec says `commercial`; the SDK's registry has no such value and refuses the manifest | SDK owners, web-shell | Use `billing` now. If a separate `commercial` domain is wanted, it is an SDK change that must ship before the manifests do |
| D-2 | Who closes the slug-free return gap (§3.4) | Billing, web-shell | Billing adds `/t/<slug>` to every return URL (COM-FE-Q3). The shell then needs nothing beyond the route |
| D-3 | The tenant UM-T1 route reachable from the shell's API client, for `tenant_admin` and `tenant_owner` | Usage & Metering, gateway | Confirm in the environment; it is the route `mfe-billing` calls too |
| D-4 | Banner links as real anchors through the router (§3.7) versus information-only banners with the action only in the remote | web-shell | Anchors; it is the point of the two spec items |
| D-5 | A "Commercial" group heading in the operator sidebar | web-shell | Flat list now; group when `AppSidebar` supports headings |
| D-6 | The O14 Review action needs the `pci_owner_reviewer` role the shell cannot see (it sets `platform_operator` from the realm alone) | IAM, web-shell (COM-FE-Q12) | The remote shows the control to every operator and the server decides; no shell change until Q12 is answered |

## 7. Changes outside the shell that this depends on

| # | Repo | Change |
|---|---|---|
| X-1 | `mfe-admin` | `infrastructure/federation/navigation.ts`: `UPGRADE_PATH` from `/billing` to `/billing/seats?buy=<n>` on the seat meter, so "Upgrade plan" opens the buy dialog |
| X-2 | `mfe-operator` | `TenantPage`: a **Commercial** link to `/operator/billing/tenants/:tenantId?slug=<slug>` (COM-FE-Q1) |
| X-3 | `platform-reactcommon` | the shared upgrade prompt (§3.12) |
| X-4 | Billing | the slug in return URLs, and `purchase=<id>` on add-on returns (COM-FE-Q3) |

## 8. Acceptance criteria

1. A tenant owner and a tenant admin see **Plan & Billing** with six children in the sidebar; a member does not; with `remote.billing.disabled` the entry is gone.
2. `/t/acme/billing/*` mounts `billing` with no props; `/operator/billing/*` mounts `billing-operator` and `/operator/*` still mounts `operator`.
3. `/billing?checkout=success` (saved workspace) lands on `/t/acme/billing?checkout=success` with the query intact, signed in or out.
4. None of the six permissions appears in `ADMIN_PERMISSIONS`; the Admin entry is unchanged for every role.
5. The past-due banner (owner) links to `/billing/invoices#payment`, the seats-full banner (owner, admin) to `/billing/seats?buy=1`; neither shows a link when `billing` is not served.
6. The quota banner shows at `warning` (dismissible) and `exceeded` (not) for owner and admin, never for a member, and shows nothing for `TENANT_NOT_METERED`, `503` or `unlimited`.
7. The tenant deployment serves no operator code and makes no `/api/v1/operator/*` request.
8. No CSP change is needed or made; the browser suite reports no CSP violation on the new pages.
9. `CHANGELOG.md`, `docs/operator-deployment.md` and the READMEs describe the two remotes.

## 9. Risks

| # | Risk | Mitigation |
|---|---|---|
| R-1 | `ADMIN_PERMISSIONS` is computed by subtraction; forgetting to subtract the new grants makes `mfe-admin` treat Billing permissions as IAM admin grants | The test in §3.3 |
| R-2 | A return to a workspace other than the one that paid (§3.4) | D-2; the remote shows real state after return, never another tenant's data |
| R-3 | The manifest lists a remote before the shell has its route, or the reverse | §4 ordering: shell first, manifests last |
| R-4 | The first links in banners change a component whose contract said "none is a button here" | Update the doc comment and the widget tests in the same PR; keep text-only when the remote is not served |
| R-5 | `ownerDomain` mismatch (D-1) makes the manifest fail to load in an environment | D-1 answered before the first manifest is published; the browser suite loads a real build |
| R-6 | The quota read (WS-COM-8) adds a request on every focus | 5-minute throttle; failures are silent; members never call it |
| R-7 | The `operator` remote's own router reacts to `/operator/billing/*` | §3.5: the shell route wins and `operator` is not mounted; confirm with its owner |
