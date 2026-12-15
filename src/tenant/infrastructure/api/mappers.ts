import { money } from '../../../shared/domain/money'
import { toPurchaseStatus, type ClientAction, type Purchase } from '../../../shared/domain/purchase'
import type * as B from '../../../shared/infrastructure/api/generated/billing'
import type * as E from '../../../shared/infrastructure/api/generated/entitlements'
import type * as U from '../../../shared/infrastructure/api/generated/usage'
import type {
  Action, ApiMeter, BillingStatus, EffectiveSet, HistoryItem, Invoice, LimitKey, LimitValue, MeterStatus, PacksResult, PaymentMethods,
  PlanChangePreview, SeatPreview, SeatUsage, Subscription, TenantInfo, TokenMeter, Usage, TrialCap,
} from '../../domain/types'

const ACTIONS: readonly Action[] = ['start_subscription', 'change_plan', 'buy_seats', 'schedule_reduction', 'buy_token_addon', 'cancel', 'resume', 'reactivate', 'update_payment_method', 'view_invoices', 'edit_billing_contact']
const STATUSES: readonly BillingStatus[] = ['none', 'incomplete', 'active', 'past_due', 'cancelled', 'ended']

export { mMoney } from '../../../shared/infrastructure/api/mapMoney'
import { mMoney } from '../../../shared/infrastructure/api/mapMoney'

export function mClientAction(c: B.ClientAction | undefined): ClientAction | undefined {
  if (!c) return undefined
  // client_secret is dropped here: it must never reach state, cache or logs (spec §5.9, BIL-API-4).
  return { type: c.type === 'payment_session' || c.type === '3ds' ? c.type : 'unknown', ...(c.expires_at ? { expiresAt: c.expires_at } : {}) }
}

export function mPurchase(p: B.PurchaseView, fallbackKind: 'seats' | 'addon' = 'seats'): Purchase {
  const kind = p.kind === 'addon' || p.kind === 'token_addon' || p.kind === 'quota_addon' ? 'addon' : p.kind === 'seats' || p.kind === 'seat' ? 'seats' : fallbackKind
  const amount = mMoney(p.amount)
  const ca = mClientAction(p.client_action)
  return {
    id: p.purchase_id ?? '',
    kind,
    status: toPurchaseStatus(p.status),
    ...(amount ? { amount } : {}),
    ...(p.seats_after !== undefined ? { seatsAfter: p.seats_after } : {}),
    ...(p.tokens_total !== undefined ? { tokensTotal: p.tokens_total } : {}),
    ...(p.pack_code ? { packCode: p.pack_code } : {}),
    ...(p.activation ? { activation: p.activation } : {}),
    ...(p.seat_update ? { seatUpdate: p.seat_update } : {}),
    ...(ca ? { clientAction: ca } : {}),
    ...(p.created_at ? { createdAt: p.created_at } : {}),
    ...(p.confirmed_at ? { confirmedAt: p.confirmed_at } : {}),
  }
}

export function mSubscription(s: B.SubscriptionView): Subscription {
  const status = (STATUSES as readonly string[]).includes(s.status ?? '') ? (s.status as BillingStatus) : 'unknown'
  const unit = mMoney(s.unit_price)
  const sp = s.scheduled_unit_price
  const spm = sp && typeof sp.amount_minor === 'number' && sp.currency ? money(sp.amount_minor, sp.currency) : undefined
  const re = s.renewal_estimate
  const reAmount = mMoney(re?.amount)
  const sr = s.scheduled_reduction
  const pc = s.pending_plan_change
  return {
    status,
    trial: s.trial === true,
    ...(s.plan ? { plan: s.plan } : {}),
    ...(s.interval === 'month' || s.interval === 'year' ? { interval: s.interval } : {}),
    ...(s.licensed_seats !== undefined ? { licensedSeats: s.licensed_seats } : {}),
    ...(unit ? { unitPrice: unit } : {}),
    ...(spm ? { scheduledUnitPrice: { amount: spm, ...(sp?.effective_at ? { effectiveAt: sp.effective_at } : {}) } } : {}),
    ...(s.current_period_end ? { currentPeriodEnd: s.current_period_end } : {}),
    ...(s.current_period_start ? { currentPeriodStart: s.current_period_start } : {}),
    autoRenew: s.auto_renew !== false,
    ...(s.cancelled_at ? { cancelledAt: s.cancelled_at } : {}),
    ...(s.past_due_since ? { pastDueSince: s.past_due_since } : {}),
    ...(re ? { renewalEstimate: { ...(re.seats !== undefined ? { seats: re.seats } : {}), ...(reAmount ? { amount: reAmount } : {}) } } : {}),
    ...(pc ? { pendingPlanChange: { ...(pc.change_id ? { id: pc.change_id } : {}), ...(pc.direction ? { direction: pc.direction } : {}), ...(pc.from_plan ? { fromPlan: pc.from_plan } : {}), ...(pc.to_plan ? { toPlan: pc.to_plan } : {}), ...(pc.effective_at ? { effectiveAt: pc.effective_at } : {}), ...(pc.status ? { status: pc.status } : {}) } } : {}),
    ...(sr ? { scheduledReduction: { ...(sr.schedule_id ? { id: sr.schedule_id } : {}), ...(sr.target_seats !== undefined ? { targetSeats: sr.target_seats } : {}), ...(sr.effective_at ? { effectiveAt: sr.effective_at } : {}), seatsInUse: sr.seats_in_use ?? null } } : {}),
    openPurchases: (s.open_purchases ?? []).map((p) => mPurchase(p)),
    collectionPaused: s.collection_paused === true,
    ...(s.provider ? { provider: s.provider } : {}),
    // An unknown action name is ignored: the UI offers only what it knows how to render.
    actions: new Set((s.actions_available ?? []).filter((a): a is Action => (ACTIONS as readonly string[]).includes(a))),
    ...(s.record_version !== undefined ? { recordVersion: s.record_version } : {}),
  }
}

const LIMIT_KEYS: readonly LimitKey[] = ['llm_token_quota_monthly', 'api_request_budget_monthly', 'api_rate_limit_rps', 'workflow_template_limit', 'tender_limit']
export function mEffectiveSet(e: E.EffectiveSetResponse): EffectiveSet {
  const limits: Partial<Record<LimitKey, LimitValue>> = {}
  for (const k of LIMIT_KEYS) {
    const l = e.limits?.[k]
    if (l) limits[k] = { value: l.value ?? null, ...(l.addon_balance ? { addonBalance: l.addon_balance } : {}) }
  }
  const tier = e.model_tier === 'basic' || e.model_tier === 'standard' || e.model_tier === 'premium' ? e.model_tier : 'unknown'
  return {
    planCode: e.plan_code ?? '',
    version: e.version ?? 0,
    limits,
    featureFlags: new Set(e.feature_flags ?? []),
    modelTier: tier,
    customBranding: e.custom_branding ?? 'none',
    ...(e.trial_profile ? { trialProfile: e.trial_profile } : {}),
    addonEligibility: Object.fromEntries(Object.entries(e.addon_eligibility ?? {}).map(([k, v]) => [k, v?.eligible === true])),
  }
}

const meterStatus = (s: string | undefined, unlimited: boolean | undefined): MeterStatus => (unlimited ? 'unlimited' : s === 'ok' || s === 'warning' || s === 'exceeded' || s === 'unlimited' ? s : 'unknown')
const act = (a: U.Activation | undefined) => (a ? { active: a.active === true, ...(a.entitlement_version !== undefined ? { entitlementVersion: a.entitlement_version } : {}), ...(a.active_version !== undefined ? { activeVersion: a.active_version } : {}) } : undefined)

export function mUsage(u: U.UsageView): Usage {
  const t = u.resources?.llm_tokens
  const a = u.resources?.api_requests
  const tUnl = t?.unlimited === true
  const aUnl = a?.unlimited === true
  const ta = act(t?.activation)
  const aa = act(a?.activation)
  const tokens: TokenMeter = {
    used: t?.used ?? 0,
    limit: tUnl ? null : (t?.limit ?? null),
    remaining: tUnl ? null : (t?.remaining ?? null),
    status: meterStatus(t?.status, tUnl),
    ...(t?.plan_quota ? { planQuota: { used: t.plan_quota.used ?? 0, limit: tUnl ? null : (t.plan_quota.limit ?? null) } } : {}),
    // settled_this_period is internal: not carried (spec §6 F2).
    ...(t?.addon ? { addon: { used: t.addon.used ?? 0, capacity: t.addon.capacity ?? 0, balanceRemaining: t.addon.balance_remaining ?? 0 } } : {}),
    ...(ta ? { activation: ta } : {}),
  }
  const api: ApiMeter = {
    used: a?.used ?? 0,
    limit: aUnl ? null : (a?.limit ?? null),
    remaining: aUnl ? null : (a?.remaining ?? null),
    status: meterStatus(a?.status, aUnl),
    ...(a?.rate_limit_rps !== undefined ? { rateLimitRps: a.rate_limit_rps } : {}),
    ...(a?.sampled_at ? { sampledAt: a.sampled_at } : {}),
    ...(aa ? { activation: aa } : {}),
  }
  const p = u.period
  return {
    ...(p?.start && p.end ? { period: { start: p.start, end: p.end, kind: p.kind === 'conversion_split' ? 'conversion_split' : 'monthly' } } : {}),
    tokens,
    api,
    ...(u.model_tier ? { modelTier: u.model_tier } : {}),
    ...(u.freshness?.as_of ? { asOf: u.freshness.as_of } : {}),
    ingestLagSeconds: u.freshness?.ingest_lag_seconds ?? 0,
  }
}

/** UM-T1's 404 TENANT_NOT_METERED: zero usage, limits come from Entitlements (spec §5.1). */
export const ZERO_USAGE: Usage = {
  tokens: { used: 0, limit: null, remaining: null, status: 'unknown' },
  api: { used: 0, limit: null, remaining: null, status: 'unknown' },
  ingestLagSeconds: 0,
}

export function mSeatUsage(r: Record<string, unknown>): SeatUsage {
  const n = (k: string, alt: string) => Number(r[k] ?? r[alt] ?? 0)
  return { licensedSeats: n('licensed_seats', 'licensedSeats'), activeUsers: n('active_users', 'activeUsers'), pendingInvitations: n('pending_invitations', 'pendingInvitations') }
}
export function mTenantInfo(r: Record<string, unknown>): TenantInfo {
  const s = (k: string) => (typeof r[k] === 'string' ? (r[k] as string) : undefined)
  const trialEndsAt = s('trial_ends_at') ?? s('trialEndsAt')
  const readOnlyUntil = s('read_only_until') ?? s('readOnlyUntil')
  return { status: s('status') ?? 'unknown', ...(trialEndsAt ? { trialEndsAt } : {}), ...(readOnlyUntil ? { readOnlyUntil } : {}) }
}

export function mPaymentMethods(l: B.PaymentMethodList): PaymentMethods {
  return {
    canManage: l.can_manage === true,
    items: (l.items ?? []).map((m) => ({
      id: m.id ?? '',
      ...(m.brand ? { brand: m.brand } : {}),
      ...(m.last4 ? { last4: m.last4 } : {}),
      ...(m.exp_month !== undefined ? { expMonth: m.exp_month } : {}),
      ...(m.exp_year !== undefined ? { expYear: m.exp_year } : {}),
      isDefault: m.is_default === true,
    })),
  }
}

export function mInvoice(i: B.InvoiceView): Invoice {
  const due = mMoney(i.amount_due)
  const paid = mMoney(i.amount_paid)
  return {
    id: i.invoice_id ?? '',
    ...(i.number ? { number: i.number } : {}),
    ...(i.kind ? { kind: i.kind } : {}),
    status: i.status ?? 'unknown',
    ...(due ? { amountDue: due } : {}),
    ...(paid ? { amountPaid: paid } : {}),
    ...(i.period_start ? { periodStart: i.period_start } : {}),
    ...(i.period_end ? { periodEnd: i.period_end } : {}),
    ...(i.issued_at ? { issuedAt: i.issued_at } : {}),
    ...(i.paid_at ? { paidAt: i.paid_at } : {}),
    ...(i.hosted_invoice_url ? { hostedInvoiceUrl: i.hosted_invoice_url } : {}),
  }
}

export const mHistory = (h: B.HistoryView): HistoryItem => ({
  at: h.occurred_at ?? '',
  ...(h.from_status ? { fromStatus: h.from_status } : {}),
  ...(h.to_status ? { toStatus: h.to_status } : {}),
  ...(h.from_plan ? { fromPlan: h.from_plan } : {}),
  ...(h.to_plan ? { toPlan: h.to_plan } : {}),
  ...(h.from_seats !== undefined ? { fromSeats: h.from_seats } : {}),
  ...(h.to_seats !== undefined ? { toSeats: h.to_seats } : {}),
  ...(h.cause ? { cause: h.cause } : {}),
  ...(h.actor ? { actor: h.actor } : {}),
})

export function mPacks(c: B.TokenPackCatalog): PacksResult {
  const tc = c.trial_cap as B.TrialCapView | undefined
  const cap: TrialCap | undefined = tc ? { ...(tc.max_packs !== undefined ? { maxPacks: tc.max_packs } : {}), ...(tc.max_amount_minor !== undefined ? { maxAmountMinor: tc.max_amount_minor } : {}), ...(tc.used_packs !== undefined ? { usedPacks: tc.used_packs } : {}), ...(tc.used_amount_minor !== undefined ? { usedAmountMinor: tc.used_amount_minor } : {}), ...(tc.currency ? { currency: tc.currency } : {}) } : undefined
  return {
    state: 'on',
    eligible: c.eligible === true,
    ...(c.ineligible_reason ? { ineligibleReason: c.ineligible_reason } : {}),
    items: (c.items ?? []).flatMap((i) => {
      const price = mMoney(i.price)
      return i.pack_code && i.tokens !== undefined && price ? [{ code: i.pack_code, tokens: i.tokens, price }] : []
    }),
    ...(c.monthly_cap_remaining_tokens !== undefined ? { monthlyCapRemainingTokens: c.monthly_cap_remaining_tokens } : {}),
    ...(cap ? { trialCap: cap } : {}),
    terms: { nonRefundable: c.terms?.non_refundable !== false, expiresAfterMonths: c.terms?.expires_after_months ?? 12, ...(c.terms?.usable_after ? { usableAfter: c.terms.usable_after } : {}) },
  }
}

export function mPlanPreview(p: B.PlanChangePreview): PlanChangePreview {
  const due = mMoney(p.amount_due_now)
  const next = mMoney(p.next_renewal_amount)
  return {
    direction: p.direction === 'upgrade' || p.direction === 'downgrade' ? p.direction : 'unknown',
    targetPlan: p.target_plan ?? '',
    ...(p.preview_id ? { previewId: p.preview_id } : {}),
    ...(p.expires_at ? { expiresAt: p.expires_at } : {}),
    ...(due ? { amountDueNow: due } : {}),
    ...(next ? { nextRenewalAmount: next } : {}),
    ...(p.effective_at ? { effectiveAt: p.effective_at } : {}),
    allowed: p.check?.allowed !== false,
    blockers: (p.check?.blockers ?? []).map((b) => ({ code: b.code ?? 'unknown', ...(b.detail ? { detail: b.detail } : {}) })),
  }
}

export function mSeatPreview(p: B.SeatPreview): SeatPreview {
  const due = mMoney(p.amount_due_now) ?? money(0, 'USD')
  const def = mMoney(p.deferred_amount)
  const next = mMoney(p.next_renewal_amount)
  return {
    previewId: p.preview_id ?? '',
    ...(p.expires_at ? { expiresAt: p.expires_at } : {}),
    seatsBefore: p.seats_before ?? 0,
    seatsAfter: p.seats_after ?? 0,
    amountDueNow: due,
    ...(def ? { deferredAmount: def } : {}),
    ...(next ? { nextRenewalAmount: next } : {}),
    ...(p.amount_source ? { amountSource: p.amount_source } : {}),
  }
}
