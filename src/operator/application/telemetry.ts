// What the operator remote reports beyond API calls: its writes.
import { noTelemetry, telemetry, type Outcome, type SharedTelemetry } from '../../shared/application/telemetry'

/** The operator write ids (also the draft and step-up ids of the action dialog). */
export const OPERATOR_ACTIONS = [
  'addon.grant', 'addon.remove', 'addon.trialcap', 'certification.review', 'certification.revoke', 'certification.submit',
  'collection.pause', 'conversion.reverse', 'conversion.stub', 'ent.override.remove', 'ent.override.set', 'ent.trial.assign',
  'ent.trial.purge', 'invoice.adjustment', 'invoice.disposition', 'invoice.refund', 'ledger.replay', 'plans.refresh',
  'pricebook.pack', 'pricebook.price', 'recon.billing', 'recon.usage', 'saga.retry', 'shortfall.resolve', 'usage.correction', 'usage.limitsync',
] as const
export type OperatorAction = (typeof OPERATOR_ACTIONS)[number]

export interface OperatorTelemetry extends SharedTelemetry {
  /** An operator write finished in the action dialog (an abandoned one is not reported). */
  operatorWriteFinished(e: { action: OperatorAction; outcome: Outcome; code?: string }): void
}

export const noOperatorTelemetry: OperatorTelemetry = { ...noTelemetry, operatorWriteFinished: () => undefined }
export const operatorTelemetry = (): OperatorTelemetry => ({ ...noOperatorTelemetry, ...telemetry<Partial<OperatorTelemetry>>() })
