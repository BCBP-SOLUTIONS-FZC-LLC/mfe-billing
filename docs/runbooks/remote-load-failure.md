# Runbook: Plan & Billing or the operator Commercial pages do not load

For the on-call engineer. `billing` loads at `/t/<slug>/billing/*` in the tenant deployment; `billing-operator` at `/operator/billing/*` in the operator deployment. Symptoms: "Something went wrong. Try again." where the page should be, or a blank slot.

## 1. Tell the cases apart

| What you see | Likely cause | Check |
|---|---|---|
| Console: `remote "billing": not in the remote manifest` (or `billing-operator`) | The environment's `/remotes/manifest.json` has no entry, or the shell dropped it | `curl -s <shell>/remotes/manifest.json`. A kill switch (`remotes.killSwitch`, flag `remote.billing.disabled`) also removes it |
| `remoteEntry.js` blocked or refused (integrity) | The manifest's `integrity` is not the sha384 of the file being served (new build, old entry) | Compare with `remote-manifest-entry.json` of the release |
| The manifest is refused at startup | `ownerDomain` is not in the SDK's registry (the spec's `commercial` is not; the build uses `billing`) | The entry's `ownerDomain` against the SDK `DOMAINS` list |
| Share-scope / `incompatible` error | The remote was built on a newer SDK than the shell serves | SDK versions of the shell and `package.json` |
| Chunk 404 or wrong content type | The ingress serves `index.html` for a missing chunk, or `/remotes/billing/<version>/` is not routed to the **tenant** image (operator likewise) | `curl -I` a chunk named in `remoteEntry.js` |
| Tenant pages load, every section says "could not be loaded" | The remote is fine; the gateway or a service is not | The message carries the trace ID; search it in the gateway and service logs |
| A section says "not available yet" | Not a failure: Billing's token-add-on routes are switched off (`404 ROUTE_NOT_FOUND`) | Billing's feature switch for the environment |
| Plan & Billing is missing from the menu for a user | Not a load failure: shown only with `read:billing` (tenant owner / admin) | The user's roles (IAM P-35) |
| After paying, the page shows "Payment received — activating" for a long time | Not a load failure: the payment is confirmed and the entitlement is not yet in force | Entitlements version and Usage & Metering limit sync for the tenant; never ask the customer to pay again |

## 2. Roll back

Each remote is immutable per version (`/remotes/billing/<version>/`). Point the environment's manifest entry back to the previous release (`entry`, `version`, `integrity` together, from that release's `…_remote-manifest-entry.json`). The two remotes roll back independently.

## 3. Kill switch

Switch the area off without a deploy: add `billing` (or `billing-operator`) to `remotes.killSwitch` in `/config/runtime.json`, or set the flag `remote.billing.disabled`. The shell hides the menu entry. Purchases already in progress are unaffected: they complete at the provider and the service.

## 4. Verify after a fix

`IMAGE=<image> BUILD_TARGET=<tenant|operator> bash .github/scripts/smoke-tests.sh` against a built image checks the container global, CORS and cache headers, the 404 rule for missing scripts, no source maps and, on what is actually served, that the tenant image has no operator routes and the operator image no tenant routes.

## Signals to alert on (proposals; the platform owns the alerting)

`web-error` and remote-load error counts for `mfe="billing"` and `mfe="billing-operator"` from the SDK; a sustained rate of `5xx` on `/api/v1/tenants/*/subscription/*/purchases`; purchases whose status stays `confirmed` beyond the activation window (reconciliation, not the UI, is the safety net).
