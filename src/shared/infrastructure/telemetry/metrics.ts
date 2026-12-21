// mfe-billing's metrics machinery, per the Enterprise Platform Observability Standard, through the SDK's
// /metrics (never a meter of our own). All metrics are Tier 3, service-specific: the registry has no `billing`
// domain metric (only `iam`) and a remote may not emit platform_* ones, and services must not invent shared
// ones. Inside web-shell the SDK scopes a remote by its manifest entry: domain `billing` (ownerDomain) and
// service = the remote's name, so the prefix is `billing_billing_` for the tenant build (`billing`) and
// `billing_operator_` for the operator build (`billing-operator`). The SDK injects domain, service and
// environment on every point, checks suffixes, prohibited labels and the label cap, and the shell exports
// (consent-gated, OTLP).
//
// This file holds what both remotes use: the machinery and the API-call metrics. Each remote defines its own
// metrics beside its own code (`tenant/infrastructure/telemetry`, `operator/infrastructure/telemetry`), so
// the other remote's vocabulary is never in its bundle (bundle-isolation).
//
// Every label has a closed value set, enforced by the types of the recorder at compile time. At run time the
// SDK validates each point itself (declared labels, registry vocabularies such as `outcome`, non-negative
// values) and drops what fails: this module does not repeat those checks. test/unit/metrics checks all
// definitions against the SDK's rules and docs/observability/metrics.md, so the inventory cannot drift from
// the code. No tenant, user, purchase or request id is ever a label.
import { getServiceMeter, type Counter, type Histogram } from '@bcbp-solutions-fzc-llc/frontend-sdk/metrics'
import { getLogger } from '@bcbp-solutions-fzc-llc/frontend-sdk/logging'
import { getTracer, withSpan } from '@bcbp-solutions-fzc-llc/frontend-sdk/tracing'
import type { ErrorSource } from '../../domain/errors'
import type { SharedTelemetry } from '../../application/telemetry'

export type Mfe = 'billing' | 'billing-operator'
/** The domain in both remotes' manifest entries (`ownerDomain`), until the SDK registry has `commercial`. */
export const DOMAIN = 'billing'

export const SOURCES: readonly ErrorSource[] = ['billing', 'entitlements', 'usage', 'gateway', 'iam', 'unknown']
export const OUTCOME = ['success', 'failure', 'error'] as const

export type Definition = {
  /** The name after the scope prefix. */
  readonly suffix: string
  readonly type: 'counter' | 'histogram'
  readonly help: string
  /** Label name → its closed set of values (bounded cardinality). */
  readonly labels: Readonly<Record<string, readonly string[]>>
}

/** The API-call metrics both remotes record. */
export const API_METRICS = {
  apiRequests: {
    suffix: 'api_requests_total',
    type: 'counter',
    help: "API calls that finished, by the service that answered (`source`), HTTP method and outcome: `success`, `failure` for a refusal for a reason (a 4xx the service chose to send), `error` for a fault (a 5xx, no response, a client timeout). Calls the SDK retried count once, by their last result. Never the route, tenant or user.",
    labels: { source: SOURCES, method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], outcome: OUTCOME },
  },
  apiRequestDuration: {
    suffix: 'api_request_duration_seconds',
    type: 'histogram',
    help: 'Time from sending an API call (retries included) to its final result, by the service that answered and outcome.',
    labels: { source: SOURCES, outcome: OUTCOME },
  },
} as const satisfies Record<string, Definition>

type LabelsOf<M extends Record<string, Definition>, K extends keyof M> = { [L in keyof M[K]['labels']]: M[K]['labels'][L] extends readonly (infer V)[] ? V : never }

/**
 * The SDK's `<domain>_<service>_` (gincommon ServicePrefix): the service is lower-cased, anything but a-z0-9
 * becomes `_`, and a leading `<domain>_` is dropped. So `billing` is `billing_billing_` and `billing-operator`
 * is `billing_operator_` (not `billing_billing_operator_`).
 */
export function metricPrefix(mfe: Mfe): string {
  let s = mfe.toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/^_+|_+$/g, '').replace(/_{2,}/g, '_')
  if (s.startsWith(`${DOMAIN}_`)) s = s.slice(DOMAIN.length + 1)
  return `${DOMAIN}_${s}_`
}
export const metricName = (d: Definition, mfe: Mfe): string => metricPrefix(mfe) + d.suffix

/**
 * A typed recorder for remote `mfe` and its metric set. The instrument is made on each use, not at import: the
 * SDK defines an instrument as soon as the page has an identity and needs this remote in the manifest for its
 * domain, which inside web-shell is true before ./App loads. The SDK keeps one instrument per name, so a
 * repeat call returns the same one. Standalone, with no manifest, it fails: that is logged once and nothing
 * is recorded (the standalone page exports no metrics anyway).
 */
export function createRecorder<M extends Record<string, Definition>>(mfe: Mfe, metrics: M) {
  let warned = false
  const instrument = (def: Definition): Counter | Histogram | undefined => {
    const name = metricName(def, mfe)
    try {
      const meter = getServiceMeter({ mfe })
      const labels = Object.keys(def.labels)
      return def.type === 'counter' ? meter.counter(name, def.help, labels) : meter.histogram(name, def.help, labels)
    } catch (error) {
      if (!warned) getLogger({ mfe }).warn('billing metrics unavailable', { error, metric: name })
      warned = true
      return undefined
    }
  }
  /** Records one point of metric `key`; `labels` is typed to the metric's closed value sets. */
  return function record<K extends keyof M>(key: K, value: number, labels: LabelsOf<M, K>): void {
    const def: Definition = metrics[key]
    const inst = instrument(def)
    if (!inst) return
    if (def.type === 'counter') (inst as Counter).add(value, labels as Record<string, string>)
    else (inst as Histogram).record(value, labels as Record<string, string>)
  }
}

/**
 * The shared port's implementation. Metrics, logs and traces all leave through the platform SDK (`/metrics`,
 * `/logging`, `/tracing`): nothing here writes to the console or talks to OpenTelemetry directly. The SDK owns the
 * transport, the consent check, the redaction and the trace context; `mfe` only scopes the records.
 */
export function sharedTelemetry(record: ReturnType<typeof createRecorder<typeof API_METRICS>>, mfe: Mfe): SharedTelemetry {
  return {
    apiCallFinished({ source, method, outcome, seconds }) {
      record('apiRequests', 1, { source: source as ErrorSource, method, outcome })
      record('apiRequestDuration', seconds, { source: source as ErrorSource, outcome })
    },
    log(level, message, attrs) {
      getLogger({ mfe })[level](message, attrs)
    },
    span: (name, fn, attrs) => withSpan(name, async () => fn(), attrs ? { ...attrs } : undefined),
    startSpan: (name, attrs) => getTracer(mfe).startSpan(name, attrs ? { ...attrs } : undefined),
  }
}
