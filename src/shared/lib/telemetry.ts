// mfe-billing's metrics, per the Enterprise Platform Observability Standard, through the SDK's /metrics
// (never a meter of our own). All are Tier 3, service-specific: the registry has no `billing` domain
// metric (only `iam`) and a remote may not emit platform_* ones, and services must not invent shared
// ones. Inside web-shell the SDK scopes a remote by its manifest entry: domain `billing`
// (ownerDomain) and service = the remote's name, so the prefix is `billing_billing_` for the tenant
// build (`billing`) and `billing_operator_` for the operator build (`billing-operator`). The
// SDK injects domain, service and environment on every point, checks suffixes, prohibited labels and
// the label cap, and the shell exports (consent-gated, OTLP).
//
// Every label has a closed value set, enforced by the types of `recordMetric` at compile time. At run
// time the SDK validates each point itself (declared labels, registry vocabularies such as `outcome`,
// non-negative values) and drops what fails: this module does not repeat those checks.
// test/unit/metrics checks these definitions against the SDK's rules and docs/observability/metrics.md,
// so the inventory cannot drift from the code. No tenant, user, purchase or request id is ever a label.
import { getServiceMeter, type Counter, type Histogram } from '@bcbp-solutions-fzc-llc/frontend-sdk/metrics'
import { getLogger } from '@bcbp-solutions-fzc-llc/frontend-sdk/logging'
import type { ErrorSource } from '../domain/errors'

export type Mfe = 'billing' | 'billing-operator'
/** The domain in both remotes' manifest entries (`ownerDomain`), until the SDK registry has `commercial`. */
export const DOMAIN = 'billing'

const SOURCES: readonly ErrorSource[] = ['billing', 'entitlements', 'usage', 'gateway', 'iam', 'unknown']
const OUTCOME = ['success', 'failure', 'error'] as const
export const OPERATOR_ACTIONS = [
  'addon.grant', 'addon.remove', 'addon.trialcap', 'certification.review', 'certification.revoke', 'certification.submit',
  'collection.pause', 'conversion.reverse', 'conversion.stub', 'ent.override.remove', 'ent.override.set', 'ent.trial.assign',
  'ent.trial.purge', 'invoice.adjustment', 'invoice.disposition', 'invoice.refund', 'ledger.replay', 'plans.refresh',
  'pricebook.pack', 'pricebook.price', 'recon.billing', 'recon.usage', 'saga.retry', 'shortfall.resolve', 'usage.correction', 'usage.limitsync',
] as const
export type OperatorAction = (typeof OPERATOR_ACTIONS)[number]

type Definition = {
  /** The name after the scope prefix. */
  readonly suffix: string
  readonly type: 'counter' | 'histogram'
  /** Which remote records it. */
  readonly mfe: Mfe | 'both'
  readonly help: string
  /** Label name → its closed set of values (bounded cardinality). */
  readonly labels: Readonly<Record<string, readonly string[]>>
}

export const METRICS = {
  apiRequests: {
    suffix: 'api_requests_total',
    type: 'counter',
    mfe: 'both',
    help: "API calls that finished, by the service that answered (`source`), HTTP method and outcome: `success`, `failure` for a refusal for a reason (a 4xx the service chose to send), `error` for a fault (a 5xx, no response, a client timeout). Calls the SDK retried count once, by their last result. Never the route, tenant or user.",
    labels: { source: SOURCES, method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], outcome: OUTCOME },
  },
  apiRequestDuration: {
    suffix: 'api_request_duration_seconds',
    type: 'histogram',
    mfe: 'both',
    help: 'Time from sending an API call (retries included) to its final result, by the service that answered and outcome.',
    labels: { source: SOURCES, outcome: OUTCOME },
  },
  purchases: {
    suffix: 'purchases_total',
    type: 'counter',
    mfe: 'billing',
    help: 'Seat and token add-on purchases the tracker followed to the end, by kind and outcome: `success` is in force (the activation rule passed), `failure` is declined, expired, cancelled or needs 3-D Secure the page cannot do, `error` is paid but not in force within the wait, or still pending when the wait ran out. A purchase is counted once, when its tracker settles.',
    labels: { kind: ['seats', 'addon'], outcome: OUTCOME },
  },
  purchaseActivationDuration: {
    suffix: 'purchase_activation_duration_seconds',
    type: 'histogram',
    mfe: 'billing',
    help: 'Time from a purchase being confirmed by the provider to the purchase being in force (seats licensed, add-on limit raised): the spec\'s 60 s target. Only purchases that got there are recorded.',
    labels: { kind: ['seats', 'addon'] },
  },
  operatorWrites: {
    suffix: 'writes_total',
    type: 'counter',
    mfe: 'billing-operator',
    help: 'Operator writes that finished in the action dialog, by action and outcome: `success`, `failure` for a refusal for a reason (a 4xx), `error` for a fault or an unknown outcome (a 5xx, no response, a timeout; the write is never resent automatically). A write abandoned before sending is not counted.',
    labels: { action: OPERATOR_ACTIONS, outcome: OUTCOME },
  },
} as const satisfies Record<string, Definition>

type Metrics = typeof METRICS
type Labels<K extends keyof Metrics> = { [L in keyof Metrics[K]['labels']]: Metrics[K]['labels'][L] extends readonly (infer V)[] ? V : never }

let scope: Mfe | undefined
let warned = false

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
export const metricName = (key: keyof Metrics, mfe: Mfe): string => metricPrefix(mfe) + METRICS[key].suffix

/** Each remote's App calls this once, before anything records: it says which remote the points belong to. */
export function configureTelemetry(mfe: Mfe): void {
  scope = mfe
  warned = false
}

/**
 * The instrument for metric `key`, or undefined. Made on each use, not at import: the SDK defines an
 * instrument as soon as the page has an identity and needs this remote in the manifest for its domain,
 * which inside web-shell is true before ./App loads. The SDK keeps one instrument per name, so a repeat
 * call returns the same one. Standalone, with no manifest, it fails: that is logged once and nothing is
 * recorded (the standalone page exports no metrics anyway).
 */
function instrument(key: keyof Metrics, mfe: Mfe): Counter | Histogram | undefined {
  const def: Definition = METRICS[key]
  const name = metricName(key, mfe)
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

/** Records one point of metric `key`; `labels` is typed to the metric's closed value sets. A no-op until `configureTelemetry` ran. */
export function recordMetric<K extends keyof Metrics>(key: K, value: number, labels: Labels<K>): void {
  if (!scope) return
  const def: Definition = METRICS[key]
  if (def.mfe !== 'both' && def.mfe !== scope) return
  const inst = instrument(key, scope)
  if (!inst) return
  if (def.type === 'counter') (inst as Counter).add(value, labels as Record<string, string>)
  else (inst as Histogram).record(value, labels as Record<string, string>)
}

/** The outcome of a failed call or write: a refusal for a reason is `failure`, a fault (5xx, no response) is `error`. */
export const failureOutcome = (status: number): 'failure' | 'error' => (status === 0 || status >= 500 ? 'error' : 'failure')
