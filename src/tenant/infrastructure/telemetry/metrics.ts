// The tenant remote's metrics (`billing_billing_*`): the shared API-call metrics and its purchases. Tier 3; see
// src/shared/infrastructure/telemetry/metrics.ts for the tiering and the rules, docs/observability/metrics.md for
// the inventory.
import { API_METRICS, OUTCOME, createRecorder, sharedTelemetry, type Definition } from '../../../shared/infrastructure/telemetry/metrics'
import type { TenantTelemetry } from '../../application/telemetry'

export const TENANT_MFE = 'billing'

export const TENANT_METRICS = {
  ...API_METRICS,
  purchases: {
    suffix: 'purchases_total',
    type: 'counter',
    help: 'Seat and token add-on purchases the tracker followed to the end, by kind and outcome: `success` is in force (the activation rule passed), `failure` is declined, expired, cancelled or needs 3-D Secure the page cannot do, `error` is paid but not in force within the wait, or still pending when the wait ran out. A purchase is counted once, when its tracker settles.',
    labels: { kind: ['seats', 'addon'], outcome: OUTCOME },
  },
  purchaseActivationDuration: {
    suffix: 'purchase_activation_duration_seconds',
    type: 'histogram',
    help: 'Time from a purchase being confirmed by the provider to the purchase being in force (seats licensed, add-on limit raised): the spec\'s 60 s target. Only purchases that got there are recorded.',
    labels: { kind: ['seats', 'addon'] },
  },
} as const satisfies Record<string, Definition>

export const tenantRecorder = () => createRecorder(TENANT_MFE, TENANT_METRICS)

/** The TenantTelemetry port over the SDK's metrics. Each call of the App's wiring makes its own recorder. */
export function metricsTelemetry(): TenantTelemetry {
  const record = tenantRecorder()
  const shared = sharedTelemetry(record, TENANT_MFE)
  return {
    ...shared,
    purchaseSettled: ({ kind, outcome, state }) => {
      record('purchases', 1, { kind, outcome })
      shared.log(outcome === 'success' ? 'info' : outcome === 'error' ? 'error' : 'warn', 'billing purchase settled', { kind, outcome, state })
    },
    purchaseActivated: ({ kind, seconds }) => record('purchaseActivationDuration', seconds, { kind }),
  }
}
