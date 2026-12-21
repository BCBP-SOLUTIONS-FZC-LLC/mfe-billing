# Metrics

mfe-billing's metrics under the Enterprise Platform Observability Standard. The machinery and the API-call metrics are in [`src/shared/infrastructure/telemetry/metrics.ts`](../../src/shared/infrastructure/telemetry/metrics.ts); each remote defines its own beside its own code ([tenant](../../src/tenant/infrastructure/telemetry/metrics.ts), [operator](../../src/operator/infrastructure/telemetry/metrics.ts)), so one remote's vocabulary is never in the other's bundle. Presentation asks ports ([shared](../../src/shared/application/telemetry.ts), [tenant](../../src/tenant/application/telemetry.ts), [operator](../../src/operator/application/telemetry.ts)) and recorded through the platform SDK's `/metrics` (never a meter of our own). Each remote's `App` wires the implementation once (`setTelemetry(metricsTelemetry())`); until then the port is a no-op, so presentation and application never import the SDK.

## Tier

| Tier | Used here | Why |
|---|---|---|
| 1 `platform_*` | None of our own | The registry's platform metrics describe servers, messaging and databases; a remote may not emit `platform_*` names that are not ratified. The browser's Core Web Vitals are recorded by web-shell, not here |
| 2 `billing_*` (domain) | None | The registry has Tier 2 metrics only for `iam`. A `billing` domain metric would need observability governance approval first; services must not invent shared metrics |
| 3 `billing_<service>_*` | Everything below | Behaviour only these two remotes have |

The SDK builds the scope: inside web-shell, `domain` is the remote's manifest `ownerDomain` (`billing`, until the SDK registry has a `commercial` domain) and `service` is its manifest name. The prefix is `<domain>_<service>_` with a leading `<domain>_` dropped from the service, so the tenant remote `billing` is **`billing_billing_`** and the operator remote `billing-operator` is **`billing_operator_`**. The SDK injects `domain`, `service` and `environment` on every series (a point that carries them itself is rejected), checks suffixes, prohibited labels and the label cap, and web-shell exports (consent-gated, OTLP). Counters end in `_total`, histograms in `_seconds`. Cross-remote aggregation is by the `service` label.

No tenant, user, purchase, invoice or request id is ever a label (the registry prohibits `*_id`, `user`, `path` and others); neither is a route. `source` is the service that answered, not a URL.

## Inventory

| Metric | Type | Remote | Labels (allowed values) | Meaning |
|---|---|---|---|---|
| `billing_billing_api_requests_total` | counter | billing | `source` (`billing`, `entitlements`, `usage`, `gateway`, `iam`, `unknown`), `method` (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`), `outcome` (`success`, `failure`, `error`) | API calls that finished, by the service that answered (`source`), HTTP method and outcome: `success`, `failure` for a refusal for a reason (a 4xx the service chose to send), `error` for a fault (a 5xx, no response, a client timeout). Calls the SDK retried count once, by their last result. Never the route, tenant or user. |
| `billing_operator_api_requests_total` | counter | billing-operator | `source` (`billing`, `entitlements`, `usage`, `gateway`, `iam`, `unknown`), `method` (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`), `outcome` (`success`, `failure`, `error`) | API calls that finished, by the service that answered (`source`), HTTP method and outcome: `success`, `failure` for a refusal for a reason (a 4xx the service chose to send), `error` for a fault (a 5xx, no response, a client timeout). Calls the SDK retried count once, by their last result. Never the route, tenant or user. |
| `billing_billing_api_request_duration_seconds` | histogram | billing | `source` (`billing`, `entitlements`, `usage`, `gateway`, `iam`, `unknown`), `outcome` (`success`, `failure`, `error`) | Time from sending an API call (retries included) to its final result, by the service that answered and outcome. |
| `billing_operator_api_request_duration_seconds` | histogram | billing-operator | `source` (`billing`, `entitlements`, `usage`, `gateway`, `iam`, `unknown`), `outcome` (`success`, `failure`, `error`) | Time from sending an API call (retries included) to its final result, by the service that answered and outcome. |
| `billing_billing_purchases_total` | counter | billing | `kind` (`seats`, `addon`), `outcome` (`success`, `failure`, `error`) | Seat and token add-on purchases the tracker followed to the end, by kind and outcome: `success` is in force (the activation rule passed), `failure` is declined, expired, cancelled or needs 3-D Secure the page cannot do, `error` is paid but not in force within the wait, or still pending when the wait ran out. A purchase is counted once, when its tracker settles. |
| `billing_billing_purchase_activation_duration_seconds` | histogram | billing | `kind` (`seats`, `addon`) | Time from a purchase being confirmed by the provider to the purchase being in force (seats licensed, add-on limit raised): the spec's 60 s target. Only purchases that got there are recorded. |
| `billing_operator_writes_total` | counter | billing-operator | `action` (26 values, see below), `outcome` (`success`, `failure`, `error`) | Operator writes that finished in the action dialog, by action and outcome: `success`, `failure` for a refusal for a reason (a 4xx), `error` for a fault or an unknown outcome (a 5xx, no response, a timeout; the write is never resent automatically). A write abandoned before sending is not counted. |


`outcome` is the registry's vocabulary (`success`, `failure`, `error`). `failure` is the system saying no for a reason (a 4xx the service chose to send); `error` is a fault (a 5xx, no response, a timeout) or, for a purchase, an unknown end.

`action` on `billing_operator_writes_total` is the operator write's id: `addon.grant`, `addon.remove`, `addon.trialcap`, `certification.review`, `certification.revoke`, `certification.submit`, `collection.pause`, `conversion.reverse`, `conversion.stub`, `ent.override.remove`, `ent.override.set`, `ent.trial.assign`, `ent.trial.purge`, `invoice.adjustment`, `invoice.disposition`, `invoice.refund`, `ledger.replay`, `plans.refresh`, `pricebook.pack`, `pricebook.price`, `recon.billing`, `recon.usage`, `saga.retry`, `shortfall.resolve`, `usage.correction`, `usage.limitsync`. It is typed (`OperatorAction`), so a new write must be added to the list, this section and the table in the same change.

Plus `domain`, `service` and `environment` on every series (SDK). Cardinality per environment: the API counter is at most 6 sources x 5 methods x 3 outcomes = 90 series per remote, its histogram 18 series x buckets; purchases 6; activation time 2; operator writes 26 x 3 = 78.

## Migration from earlier names

None. LLD §18 listed planned names (`billing_purchase_total`, `billing_activation_seconds`, `billing_preview_refresh_total`, `billing_api_error_total`, `operator_write_total`); none was ever emitted, so there is nothing to run in parallel and no sunset period. They are replaced by the names above, which follow the standard, and the LLD now points here. `billing_preview_refresh_total` and `billing_api_error_total` have no counterpart: previews are ordinary API calls (covered by `api_requests_total`), and an error code is unbounded as a label.

## Rules (checked in CI)

`npm test` runs `test/unit/metrics/metrics.test.tsx`; CI's `Validate / Test` job runs it on every PR. It checks:

| Rule | Check |
|---|---|
| Namespace | Every name is `billing_billing_*` or `billing_operator_*` (the SDK's own prefix rule is mirrored and compared with what the SDK accepts); none is a `platform_*`, a registry metric of any tier or a legacy name |
| Suffix | Counters end in `_total`, histograms in `_seconds` |
| Required labels | `domain`, `service`, `environment` are not declared (the SDK injects them) and appear on every recorded series as `billing` / the remote's name / `test` |
| Prohibited labels | No registry-prohibited name or suffix; at most 8 labels; a bounded value set for each; at most 200 series per metric |
| Label vocabulary | Every label has a closed value set, enforced by `recordMetric`'s types; a label the registry defines (`outcome`) only uses the registry's values, and the SDK drops a value outside it at run time |
| SDK compliance | With both remotes in the manifest, the SDK accepts every definition and a metric one remote owns is not recorded by the other |
| Inventory | The table above matches the three metrics files row for row, and every operator action is listed |
| Behaviour | API calls, operator writes (success, 4xx, 5xx) and the standalone no-op are recorded as documented |

## Logs and traces

Logs, metrics and traces all leave through the platform SDK (`frontend-sdk/logging`, `/metrics`, `/tracing`) and only from `shared/infrastructure/telemetry`, behind the telemetry ports (`log`, `span`, `startSpan` next to the metric calls). The SDK owns the transport, consent, redaction and the trace context; a test fails on `console.*`, the OpenTelemetry API, beacons and home-made error hooks. The shell starts logging and tracing; the SDK's HTTP client already makes one span per API call and sends `traceparent`.

| Signal | Name | Level / attributes |
|---|---|---|
| Log | `billing api call failed` | `warn` on a fault (5xx, no response), `debug` on a refusal (4xx); `source`, `method`, `status`, `code`, `trace_id` when the problem carries one. Never a route, id or body |
| Log | `billing purchase settled` | `info` success, `warn` failure, `error` unknown end; `kind`, `outcome`, `state` |
| Log | `billing operator write finished` | `info` success, `warn` refusal, `error` fault; `action`, `outcome`, `code` |
| Log | `billing provider url rejected` | `warn`; `reason` (`not_allow_listed` or `missing`). Never the URL |
| Log | `billing metrics unavailable` | `warn`, once, when the page has no manifest entry (standalone) |
| Span | `billing.purchase.activation` | confirmed to in force; `kind`, `outcome` |
| Span | `billing.operator.write` | one operator write; `action`; a failed write marks the span as an error |

Attributes follow the same rule as metric labels: bounded values only, no tenant, user, purchase or invoice id.

## Dashboards, alerts, recording rules and SLOs (proposals)

This repository does not hold the platform's Prometheus or Grafana configuration. Whoever owns the frontend dashboards can start from these. Series arrive with OTLP delta temporality and are stored as Prometheus counters.

```promql
# Recording rules
billing:api_errors:ratio5m =
  sum by (environment, service, source) (rate(billing_billing_api_requests_total{outcome="error"}[5m]))
  / sum by (environment, service, source) (rate(billing_billing_api_requests_total[5m]))
billing:api_duration:p95_5m =
  histogram_quantile(0.95, sum by (environment, source, le) (rate(billing_billing_api_request_duration_seconds_bucket{outcome="success"}[5m])))
billing:purchases_not_in_force:ratio1h =
  sum by (environment) (increase(billing_billing_purchases_total{outcome="error"}[1h]))
  / sum by (environment) (increase(billing_billing_purchases_total[1h]))
billing:activation:p95_1h =
  histogram_quantile(0.95, sum by (environment, kind, le) (rate(billing_billing_purchase_activation_duration_seconds_bucket[1h])))
billing:operator_write_errors:ratio1h =
  sum by (environment, action) (increase(billing_operator_writes_total{outcome="error"}[1h]))
  / sum by (environment, action) (increase(billing_operator_writes_total[1h]))
```

The operator remote's API series are `billing_operator_api_requests_total` and `billing_operator_api_request_duration_seconds_bucket`; use the same expressions with that prefix (or match both with `{__name__=~"billing_(billing|operator)_api_requests_total"}`).

| Proposal | Expression | Threshold |
|---|---|---|
| Alert: billing API failing | `billing:api_errors:ratio5m` | > 5% for 10 min, with at least 20 calls in the window |
| Alert: billing API slow | `billing:api_duration:p95_5m` | > 3 s for 15 min |
| Alert: paid but not in force | `billing:purchases_not_in_force:ratio1h` | > 0 with at least 3 purchases in the hour (a paid purchase the UI could not confirm; see the runbook) |
| SLO: activation within 60 s | share of `billing_billing_purchase_activation_duration_seconds` in `le="60"` | 95% over 28 days (the spec's target; the tracker waits 2 minutes before it gives up) |
| SLO: API availability | non-`error` / all `billing_billing_api_requests_total` | 99.5% over 28 days |

Thresholds are starting points. Browser metrics depend on consent, so absolute counts undercount traffic: alert on ratios, not on volume.

**HPA:** not applicable. Both remotes are static files (S3/CloudFront, or nginx); nothing scales on these metrics.

## Runbook

| Symptom | Check |
|---|---|
| No `billing_*` series at all | Is each remote in the environment's `/remotes/manifest.json` with `ownerDomain: "billing"`? Without it the SDK cannot scope the metrics and the console shows `billing metrics unavailable` once. Standalone pages export nothing by design |
| Series under another `domain` or `service` | The manifest key or `ownerDomain` changed. The prefix check in the SDK then drops the points. Fix the manifest; renaming the metrics is a contract change (see below) |
| API error ratio up | `source` says which service: `billing`, `entitlements`, `usage`, `gateway` or `iam`. Compare with that service's `platform_http_request_duration_seconds` and `platform_http_requests_total` for the same window |
| `purchases_total{outcome="error"}` rising | A purchase was paid (or still pending) and the page could not confirm it in force within the wait. Check Entitlements and Usage (activation) and the IAM seat count; the tracker already tells the user it is being applied. See `docs/runbooks` |
| `purchases_total{outcome="failure"}` up | Declines, expiries and cancellations; not a platform fault. A jump after a release may be the provider's hosted page |
| Activation p95 above 60 s | The delay is between the provider confirming and the entitlement or seat count changing: look at Entitlements and Usage ingestion lag |
| Operator write errors by `action` | `outcome="error"` is a fault or an unknown outcome (the write is never resent automatically; the operator is told to re-read state). Look at the gateway and the owning service for that `action` |

## Changing a metric

Names, labels and their values are part of the observability contract. Adding a metric or a label value: add it to the remote's `infrastructure/telemetry/metrics.ts` (or the shared one, for a metric both record), its port, and the table above in the same PR (the test fails otherwise). Renaming or removing one: emit the old and the new in parallel for a compatibility period, move dashboards, alerts, recording rules, SLOs and HPA references, mark the old one deprecated here, and remove it after the approved sunset period. A new `platform_*` or domain-shared (`billing_*`) metric is not ours to add: it goes to observability governance, with its definition, labels, allowed values and aggregation, first.
