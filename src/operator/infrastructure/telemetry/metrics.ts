// The operator remote's metrics (`billing_operator_*`): the shared API-call metrics and its writes. Tier 3; see
// src/shared/infrastructure/telemetry/metrics.ts for the tiering and the rules, docs/observability/metrics.md for
// the inventory.
import { API_METRICS, OUTCOME, createRecorder, sharedTelemetry, type Definition } from '../../../shared/infrastructure/telemetry/metrics'
import { OPERATOR_ACTIONS, type OperatorTelemetry } from '../../application/telemetry'

export const OPERATOR_MFE = 'billing-operator'

export const OPERATOR_METRICS = {
  ...API_METRICS,
  operatorWrites: {
    suffix: 'writes_total',
    type: 'counter',
    help: 'Operator writes that finished in the action dialog, by action and outcome: `success`, `failure` for a refusal for a reason (a 4xx), `error` for a fault or an unknown outcome (a 5xx, no response, a timeout; the write is never resent automatically). A write abandoned before sending is not counted.',
    labels: { action: OPERATOR_ACTIONS, outcome: OUTCOME },
  },
} as const satisfies Record<string, Definition>

export const operatorRecorder = () => createRecorder(OPERATOR_MFE, OPERATOR_METRICS)

/** The OperatorTelemetry port over the SDK's metrics. */
export function metricsTelemetry(): OperatorTelemetry {
  const record = operatorRecorder()
  const shared = sharedTelemetry(record, OPERATOR_MFE)
  return {
    ...shared,
    operatorWriteFinished: ({ action, outcome, code }) => {
      record('operatorWrites', 1, { action, outcome })
      shared.log(outcome === 'success' ? 'info' : outcome === 'error' ? 'error' : 'warn', 'billing operator write finished', { action, outcome, ...(code ? { code } : {}) })
    },
  }
}
