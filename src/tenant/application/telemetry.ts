// What the tenant remote reports beyond API calls: its purchases.
import { noTelemetry, telemetry, type Outcome, type SharedTelemetry } from '../../shared/application/telemetry'

export type PurchaseKind = 'seats' | 'addon'

export interface TenantTelemetry extends SharedTelemetry {
  /** A purchase's tracker settled: counted once per purchase. */
  purchaseSettled(e: { kind: PurchaseKind; outcome: Outcome; state: string }): void
  /** A purchase went from confirmed to in force, after `seconds`. */
  purchaseActivated(e: { kind: PurchaseKind; seconds: number }): void
}

export const noTenantTelemetry: TenantTelemetry = { ...noTelemetry, purchaseSettled: () => undefined, purchaseActivated: () => undefined }
/** The wired implementation, or a no-op until the App wired one (a test, a standalone render). */
export const tenantTelemetry = (): TenantTelemetry => ({ ...noTenantTelemetry, ...telemetry<Partial<TenantTelemetry>>() })
