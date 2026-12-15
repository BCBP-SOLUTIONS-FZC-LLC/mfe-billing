import type { Money } from './money'

export type PurchaseStatus = 'pending_payment' | 'requires_action' | 'confirmed' | 'failed' | 'expired' | 'cancelled' | 'unknown'
const STATUSES: readonly PurchaseStatus[] = ['pending_payment', 'requires_action', 'confirmed', 'failed', 'expired', 'cancelled']
export const toPurchaseStatus = (s: unknown): PurchaseStatus => (STATUSES as readonly unknown[]).includes(s) ? (s as PurchaseStatus) : 'unknown'

export interface ClientAction {
  readonly type: 'payment_session' | '3ds' | 'unknown'
  readonly expiresAt?: string
  // client_secret is deliberately not carried: Phase 1 has no component that could use it (spec §5.9, COM-FE-Q2).
}

export interface Purchase {
  readonly id: string
  readonly kind: 'seats' | 'addon'
  readonly status: PurchaseStatus
  readonly amount?: Money
  readonly seatsAfter?: number
  readonly tokensTotal?: number
  readonly packCode?: string
  readonly activation?: string
  readonly seatUpdate?: string
  readonly clientAction?: ClientAction
  readonly createdAt?: string
  readonly confirmedAt?: string
  readonly declineReason?: string
}

/** What the tracker shows (LLD §12.1). */
export type TrackerState = 'processing' | 'needs_customer' | 'paid_activating' | 'paid_slow' | 'done' | 'failed' | 'not_completed' | 'still_processing' | 'unsupported_3ds'

export interface TrackerInput {
  readonly status: PurchaseStatus
  readonly clientAction?: ClientAction
  /** The activation rule (spec §2.5) passes. */
  readonly inForce: boolean
  readonly elapsedMs: number
  readonly budgetMs: number
  readonly hostedPaymentAvailable: boolean
}

/** Pure: the tracker never exposes a pay action from paid_activating, paid_slow or done. */
export function trackerState(i: TrackerInput): TrackerState {
  switch (i.status) {
    case 'confirmed':
      if (i.inForce) return 'done'
      return i.elapsedMs >= i.budgetMs ? 'paid_slow' : 'paid_activating'
    case 'failed':
      return 'failed'
    case 'expired':
    case 'cancelled':
      return 'not_completed'
    case 'requires_action':
      if (i.clientAction?.type === '3ds' && !i.hostedPaymentAvailable) return 'unsupported_3ds'
      return 'needs_customer'
    case 'pending_payment':
      return i.elapsedMs >= i.budgetMs ? 'still_processing' : 'processing'
    default:
      return i.elapsedMs >= i.budgetMs ? 'still_processing' : 'processing'
  }
}

export const TRACKER_TERMINAL: readonly TrackerState[] = ['done', 'failed', 'not_completed', 'unsupported_3ds']
