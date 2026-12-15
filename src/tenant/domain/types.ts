import type { Money } from '../../shared/domain/money'
import type { Purchase, ClientAction } from '../../shared/domain/purchase'

export type Unknown = { readonly kind: 'unknown' }
export type BillingStatus = 'none' | 'incomplete' | 'active' | 'past_due' | 'cancelled' | 'ended' | 'unknown'
export type PlanCode = string
export type Action =
  | 'start_subscription' | 'change_plan' | 'buy_seats' | 'schedule_reduction' | 'buy_token_addon'
  | 'cancel' | 'resume' | 'reactivate' | 'update_payment_method' | 'view_invoices' | 'edit_billing_contact'

export interface PlanChangeView {
  readonly id?: string
  readonly direction?: string
  readonly fromPlan?: string
  readonly toPlan?: string
  readonly effectiveAt?: string
  readonly status?: string
}
export interface ScheduledReduction {
  readonly id?: string
  readonly targetSeats?: number
  readonly effectiveAt?: string
  readonly seatsInUse?: number | null
}

export interface Subscription {
  readonly status: BillingStatus
  readonly trial: boolean
  readonly plan?: PlanCode
  readonly interval?: 'month' | 'year'
  readonly licensedSeats?: number
  readonly unitPrice?: Money
  readonly scheduledUnitPrice?: { readonly amount: Money; readonly effectiveAt?: string }
  readonly currentPeriodEnd?: string
  readonly currentPeriodStart?: string
  readonly autoRenew: boolean
  readonly cancelledAt?: string
  readonly pastDueSince?: string
  readonly renewalEstimate?: { readonly seats?: number; readonly amount?: Money }
  readonly pendingPlanChange?: PlanChangeView
  readonly scheduledReduction?: ScheduledReduction
  readonly openPurchases: readonly Purchase[]
  readonly collectionPaused: boolean
  readonly provider?: string
  readonly actions: ReadonlySet<Action>
  readonly recordVersion?: number
}

export type LimitKey = 'llm_token_quota_monthly' | 'api_request_budget_monthly' | 'api_rate_limit_rps' | 'workflow_template_limit' | 'tender_limit'
export interface LimitValue {
  /** null = unlimited, always. */
  readonly value: number | null
  readonly addonBalance?: number
}
export interface EffectiveSet {
  readonly planCode: PlanCode
  readonly version: number
  readonly limits: Readonly<Partial<Record<LimitKey, LimitValue>>>
  readonly featureFlags: ReadonlySet<string>
  readonly modelTier: 'basic' | 'standard' | 'premium' | 'unknown'
  readonly customBranding: string
  readonly trialProfile?: string
  readonly addonEligibility: Readonly<Record<string, boolean>>
  // Entitlements' `state` is deliberately not here: a tenant never sees it (spec §2.3).
}

export type MeterStatus = 'ok' | 'warning' | 'exceeded' | 'unlimited' | 'unknown'
export interface Activation {
  readonly active: boolean
  readonly entitlementVersion?: number
  readonly activeVersion?: number
}
export interface TokenMeter {
  readonly used: number
  readonly limit: number | null
  readonly remaining: number | null
  readonly status: MeterStatus
  readonly planQuota?: { readonly used: number; readonly limit: number | null }
  readonly addon?: { readonly used: number; readonly capacity: number; readonly balanceRemaining: number }
  readonly activation?: Activation
}
export interface ApiMeter {
  readonly used: number
  readonly limit: number | null
  readonly remaining: number | null
  readonly status: MeterStatus
  readonly rateLimitRps?: number
  readonly sampledAt?: string
  readonly activation?: Activation
}
export interface Usage {
  readonly period?: { readonly start: string; readonly end: string; readonly kind: 'monthly' | 'conversion_split' }
  readonly tokens: TokenMeter
  readonly api: ApiMeter
  readonly modelTier?: string
  readonly asOf?: string
  readonly ingestLagSeconds: number
}

export interface SeatUsage {
  readonly licensedSeats: number
  readonly activeUsers: number
  readonly pendingInvitations: number
}
export interface TenantInfo {
  readonly status: string
  readonly trialEndsAt?: string
  readonly readOnlyUntil?: string
}

export interface PaymentMethod {
  readonly id: string
  readonly brand?: string
  readonly last4?: string
  readonly expMonth?: number
  readonly expYear?: number
  readonly isDefault: boolean
}
export interface PaymentMethods {
  readonly items: readonly PaymentMethod[]
  readonly canManage: boolean
}
export interface BillingContact {
  readonly name?: string
  readonly email?: string
  readonly company?: string
  readonly country?: string
  readonly taxId?: string
  readonly recordVersion?: number
}
export interface Invoice {
  readonly id: string
  readonly number?: string
  readonly kind?: string
  readonly status: string
  readonly amountDue?: Money
  readonly amountPaid?: Money
  readonly periodStart?: string
  readonly periodEnd?: string
  readonly issuedAt?: string
  readonly paidAt?: string
  readonly hostedInvoiceUrl?: string
}
export interface HistoryItem {
  readonly at: string
  readonly fromStatus?: string
  readonly toStatus?: string
  readonly fromPlan?: string
  readonly toPlan?: string
  readonly fromSeats?: number
  readonly toSeats?: number
  readonly cause?: string
  readonly actor?: string
}
export interface Page<T> {
  readonly items: readonly T[]
  readonly nextCursor?: string
}

export interface TokenPack {
  readonly code: string
  readonly tokens: number
  readonly price: Money
}
export interface TrialCap {
  readonly maxPacks?: number
  readonly maxAmountMinor?: number
  readonly usedPacks?: number
  readonly usedAmountMinor?: number
  readonly currency?: string
}
export type PacksResult =
  | { readonly state: 'off' }
  | {
      readonly state: 'on'
      readonly eligible: boolean
      readonly ineligibleReason?: string
      readonly items: readonly TokenPack[]
      readonly monthlyCapRemainingTokens?: number
      readonly trialCap?: TrialCap
      readonly terms: { readonly nonRefundable: boolean; readonly expiresAfterMonths: number; readonly usableAfter?: string }
    }

export interface PlanChangePreview {
  readonly direction: 'upgrade' | 'downgrade' | 'unknown'
  readonly targetPlan: string
  readonly previewId?: string
  readonly expiresAt?: string
  readonly amountDueNow?: Money
  readonly nextRenewalAmount?: Money
  readonly effectiveAt?: string
  readonly allowed: boolean
  readonly blockers: readonly { readonly code: string; readonly detail?: string }[]
}
export interface SeatPreview {
  readonly previewId: string
  readonly expiresAt?: string
  readonly seatsBefore: number
  readonly seatsAfter: number
  readonly amountDueNow: Money
  readonly deferredAmount?: Money
  readonly nextRenewalAmount?: Money
  readonly amountSource?: string
}

export interface CheckoutSession {
  readonly checkoutUrl: string
  readonly expiresAt?: string
  readonly price?: Money
}

export type PlanChangeOutcome =
  | { readonly kind: 'applied' }
  | { readonly kind: 'scheduled'; readonly effectiveAt?: string }
  | { readonly kind: 'pending_payment' }
  | { readonly kind: 'requires_action'; readonly clientAction?: ClientAction }

export type PurchaseOutcome =
  | { readonly kind: 'confirmed'; readonly purchase: Purchase }
  | { readonly kind: 'pending'; readonly purchase: Purchase }
  | { readonly kind: 'requires_action'; readonly purchase: Purchase }

export type { Purchase }
