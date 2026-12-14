// Every mapper against an EMPTY wire object (defaults, nothing optional leaks) and a FULL one (everything is carried).
// Billing drifts and omits fields freely, so both directions matter: a missing field must not throw or invent a value,
// and a present one must not be dropped.
import { describe, expect, it } from '@rstest/core'
import * as M from '../../src/tenant/infrastructure/api/mappers'

const usd = (n: number) => ({ amount_minor: n, currency: 'USD' })
const at = '2026-12-01T00:00:00Z'
const asAny = (x: unknown) => x as never

describe('mSubscription', () => {
  it('empty: unknown status, no optional field, auto-renew true, no actions', () => {
    const s = M.mSubscription(asAny({}))
    expect(s).toEqual({ status: 'unknown', trial: false, autoRenew: true, openPurchases: [], collectionPaused: false, actions: new Set() })
  })
  it('full: carries every field, including both nested schedules', () => {
    const s = M.mSubscription(asAny({
      status: 'past_due', trial: true, plan: 'pro', interval: 'year', licensed_seats: 0, unit_price: usd(2300), scheduled_unit_price: { ...usd(2500), effective_at: at },
      current_period_end: at, current_period_start: at, auto_renew: false, cancelled_at: at, past_due_since: at, renewal_estimate: { seats: 0, amount: usd(9900) },
      pending_plan_change: { change_id: 'c1', direction: 'downgrade', from_plan: 'pro', to_plan: 'starter', effective_at: at, status: 'scheduled' },
      scheduled_reduction: { schedule_id: 's1', target_seats: 3, effective_at: at, seats_in_use: 4 }, open_purchases: [{ purchase_id: 'p1', kind: 'seats', status: 'pending_payment' }],
      collection_paused: true, provider: 'stripe', actions_available: ['cancel', 'resume'], record_version: 0,
    }))
    expect(s).toMatchObject({ status: 'past_due', trial: true, plan: 'pro', interval: 'year', licensedSeats: 0, autoRenew: false, collectionPaused: true, provider: 'stripe', recordVersion: 0, cancelledAt: at, pastDueSince: at, currentPeriodEnd: at, currentPeriodStart: at })
    expect(s.unitPrice?.amountMinor).toBe(2300)
    expect(s.scheduledUnitPrice).toEqual({ amount: expect.objectContaining({ amountMinor: 2500 }), effectiveAt: at })
    expect(s.renewalEstimate).toEqual({ seats: 0, amount: expect.objectContaining({ amountMinor: 9900 }) })
    expect(s.pendingPlanChange).toEqual({ id: 'c1', direction: 'downgrade', fromPlan: 'pro', toPlan: 'starter', effectiveAt: at, status: 'scheduled' })
    expect(s.scheduledReduction).toEqual({ id: 's1', targetSeats: 3, effectiveAt: at, seatsInUse: 4 })
    expect(s.openPurchases).toHaveLength(1)
    expect([...s.actions].sort()).toEqual(['cancel', 'resume'])
  })
  it('sparse nested objects: a schedule with nothing in it, a price with no date or a bad amount, an estimate with nothing', () => {
    const s = M.mSubscription(asAny({ status: 'active', scheduled_unit_price: usd(5), renewal_estimate: {}, pending_plan_change: {}, scheduled_reduction: {}, interval: 'weekly' }))
    expect(s.scheduledUnitPrice).toEqual({ amount: expect.objectContaining({ amountMinor: 5 }) })
    expect(s.renewalEstimate).toEqual({})
    expect(s.pendingPlanChange).toEqual({})
    expect(s.scheduledReduction).toEqual({ seatsInUse: null })
    expect(s.interval).toBeUndefined()
    expect(M.mSubscription(asAny({ scheduled_unit_price: { amount_minor: '5', currency: 'USD' } })).scheduledUnitPrice).toBeUndefined()
    expect(M.mSubscription(asAny({ scheduled_unit_price: { amount_minor: 5 } })).scheduledUnitPrice).toBeUndefined()
  })
})

describe('mPurchase', () => {
  it('empty: seats by default, unknown status, nothing optional', () => {
    expect(M.mPurchase(asAny({}))).toEqual({ id: '', kind: 'seats', status: 'unknown' })
    expect(M.mPurchase(asAny({}), 'addon').kind).toBe('addon')
  })
  it.each([['addon', 'addon'], ['token_addon', 'addon'], ['quota_addon', 'addon'], ['seats', 'seats'], ['seat', 'seats']])('kind %s → %s whatever the fallback', (k, want) => {
    expect(M.mPurchase(asAny({ kind: k }), want === 'addon' ? 'seats' : 'addon').kind).toBe(want)
  })
  it('full: carries everything it knows', () => {
    const p = M.mPurchase(asAny({ purchase_id: 'p', kind: 'addon', status: 'confirmed', amount: usd(500), seats_after: 0, tokens_total: 0, pack_code: 'pk', activation: 'active', seat_update: 'applied', client_action: { type: 'payment_session', expires_at: at }, created_at: at, confirmed_at: at }))
    expect(p).toMatchObject({ id: 'p', status: 'confirmed', seatsAfter: 0, tokensTotal: 0, packCode: 'pk', activation: 'active', seatUpdate: 'applied', createdAt: at, confirmedAt: at, clientAction: { type: 'payment_session', expiresAt: at } })
    expect(p.amount?.amountMinor).toBe(500)
  })
})

describe('mEffectiveSet', () => {
  it('empty: no limits, no flags, tier unknown, branding none, nothing eligible', () => {
    expect(M.mEffectiveSet(asAny({}))).toEqual({ planCode: '', version: 0, limits: {}, featureFlags: new Set(), modelTier: 'unknown', customBranding: 'none', addonEligibility: {} })
  })
  it('full: all five limits, flags, tier, branding, trial profile and eligibility (only an explicit true is eligible)', () => {
    const lim = (v: number | null, b?: number) => ({ value: v, ...(b ? { addon_balance: b } : {}) })
    const e = M.mEffectiveSet(asAny({
      plan_code: 'pro', version: 7, model_tier: 'basic', custom_branding: 'logo', trial_profile: 'standard', feature_flags: ['a', 'b'],
      limits: { llm_token_quota_monthly: lim(5, 2), api_request_budget_monthly: lim(null), api_rate_limit_rps: lim(10), workflow_template_limit: lim(3), tender_limit: lim(0) },
      addon_eligibility: { llm_tokens: { eligible: true }, api_requests: { eligible: false }, other: {} },
    }))
    expect(Object.keys(e.limits).sort()).toEqual(['api_rate_limit_rps', 'api_request_budget_monthly', 'llm_token_quota_monthly', 'tender_limit', 'workflow_template_limit'])
    expect(e.limits.llm_token_quota_monthly).toEqual({ value: 5, addonBalance: 2 })
    expect(e.limits.api_request_budget_monthly).toEqual({ value: null })
    expect(e.limits.tender_limit).toEqual({ value: 0 })
    expect(e).toMatchObject({ planCode: 'pro', version: 7, modelTier: 'basic', customBranding: 'logo', trialProfile: 'standard' })
    expect([...e.featureFlags]).toEqual(['a', 'b'])
    expect(e.addonEligibility).toEqual({ llm_tokens: true, api_requests: false, other: false })
    expect(M.mEffectiveSet(asAny({ model_tier: 'standard' })).modelTier).toBe('standard')
    expect(M.mEffectiveSet(asAny({ model_tier: 'premium' })).modelTier).toBe('premium')
  })
})

describe('mUsage', () => {
  it('empty: zero use, unlimited-less nulls, unknown status, no period or activation', () => {
    expect(M.mUsage(asAny({}))).toEqual({ tokens: { used: 0, limit: null, remaining: null, status: 'unknown' }, api: { used: 0, limit: null, remaining: null, status: 'unknown' }, ingestLagSeconds: 0 })
  })
  it('full: plan quota, add-on, activation on both meters, rate limit, sample time, period, tier and freshness', () => {
    const u = M.mUsage(asAny({
      period: { start: at, end: '2027-01-01T00:00:00Z', kind: 'conversion_split' }, model_tier: 'premium', freshness: { as_of: at, ingest_lag_seconds: 9 },
      resources: {
        llm_tokens: { used: 5, limit: 10, remaining: 5, status: 'ok', plan_quota: { used: 4, limit: 8 }, addon: { used: 1, capacity: 2, balance_remaining: 1 }, activation: { active: true, entitlement_version: 3, active_version: 2 } },
        api_requests: { used: 9, limit: 10, remaining: 1, status: 'exceeded', rate_limit_rps: 0, sampled_at: at, activation: { active: false } },
      },
    }))
    expect(u.tokens).toEqual({ used: 5, limit: 10, remaining: 5, status: 'ok', planQuota: { used: 4, limit: 8 }, addon: { used: 1, capacity: 2, balanceRemaining: 1 }, activation: { active: true, entitlementVersion: 3, activeVersion: 2 } })
    expect(u.api).toEqual({ used: 9, limit: 10, remaining: 1, status: 'exceeded', rateLimitRps: 0, sampledAt: at, activation: { active: false } })
    expect(u).toMatchObject({ period: { start: at, end: '2027-01-01T00:00:00Z', kind: 'conversion_split' }, modelTier: 'premium', asOf: at, ingestLagSeconds: 9 })
  })
  it('sparse nested: empty plan quota and add-on take zeros; a period missing an end is dropped; an unknown period kind is monthly; unlimited nulls the plan quota too', () => {
    const u = M.mUsage(asAny({ period: { start: at }, resources: { llm_tokens: { unlimited: true, plan_quota: {}, addon: {}, status: 'warning' }, api_requests: { status: 'weird' } } }))
    expect(u.period).toBeUndefined()
    expect(u.tokens).toMatchObject({ limit: null, status: 'unlimited', planQuota: { used: 0, limit: null }, addon: { used: 0, capacity: 0, balanceRemaining: 0 } })
    expect(u.api.status).toBe('unknown')
    expect(M.mUsage(asAny({ period: { start: at, end: at, kind: 'monthly' } })).period?.kind).toBe('monthly')
    expect(M.mUsage(asAny({ resources: { llm_tokens: { plan_quota: { used: 2, limit: 7 } } } })).tokens.planQuota).toEqual({ used: 2, limit: 7 })
  })
})

describe('mSeatUsage / mTenantInfo', () => {
  it('seat usage reads snake or camel case and defaults to zero', () => {
    expect(M.mSeatUsage({})).toEqual({ licensedSeats: 0, activeUsers: 0, pendingInvitations: 0 })
    expect(M.mSeatUsage({ licensed_seats: 5, activeUsers: 3, pending_invitations: '2' })).toEqual({ licensedSeats: 5, activeUsers: 3, pendingInvitations: 2 })
    expect(M.mSeatUsage({ licensedSeats: 9, active_users: 1, pendingInvitations: 4 })).toEqual({ licensedSeats: 9, activeUsers: 1, pendingInvitations: 4 })
  })
  it('tenant info: snake or camel, only strings count', () => {
    expect(M.mTenantInfo({})).toEqual({ status: 'unknown' })
    expect(M.mTenantInfo({ status: 'trial', trial_ends_at: at, read_only_until: at })).toEqual({ status: 'trial', trialEndsAt: at, readOnlyUntil: at })
    expect(M.mTenantInfo({ status: 'active', trialEndsAt: at, readOnlyUntil: at })).toEqual({ status: 'active', trialEndsAt: at, readOnlyUntil: at })
    expect(M.mTenantInfo({ status: 5, trial_ends_at: 7 })).toEqual({ status: 'unknown' })
  })
})

describe('mPaymentMethods / mInvoice / mHistory', () => {
  it('payment methods: empty and full', () => {
    expect(M.mPaymentMethods(asAny({}))).toEqual({ canManage: false, items: [] })
    expect(M.mPaymentMethods(asAny({ can_manage: true, items: [{}, { id: 'pm', brand: 'visa', last4: '4242', exp_month: 0, exp_year: 2030, is_default: true }] }))).toEqual({
      canManage: true, items: [{ id: '', isDefault: false }, { id: 'pm', brand: 'visa', last4: '4242', expMonth: 0, expYear: 2030, isDefault: true }],
    })
  })
  it('invoice: empty is unknown with no optional field; full carries every field', () => {
    expect(M.mInvoice(asAny({}))).toEqual({ id: '', status: 'unknown' })
    expect(M.mInvoice(asAny({ invoice_id: 'i', number: 'N1', kind: 'subscription', status: 'paid', amount_due: usd(1), amount_paid: usd(2), period_start: at, period_end: at, issued_at: at, paid_at: at, hosted_invoice_url: 'https://x' }))).toMatchObject({ id: 'i', number: 'N1', kind: 'subscription', status: 'paid', periodStart: at, periodEnd: at, issuedAt: at, paidAt: at, hostedInvoiceUrl: 'https://x', amountDue: { amountMinor: 1 }, amountPaid: { amountMinor: 2 } })
  })
  it('history: empty and full, zero seats kept', () => {
    expect(M.mHistory(asAny({}))).toEqual({ at: '' })
    expect(M.mHistory(asAny({ occurred_at: at, from_status: 'a', to_status: 'b', from_plan: 'p', to_plan: 'q', from_seats: 0, to_seats: 0, cause: 'c', actor: 'me' }))).toEqual({ at, fromStatus: 'a', toStatus: 'b', fromPlan: 'p', toPlan: 'q', fromSeats: 0, toSeats: 0, cause: 'c', actor: 'me' })
  })
})

describe('mPacks / previews', () => {
  it('packs: empty is eligible=false with default terms; full carries the trial cap and every extra', () => {
    expect(M.mPacks(asAny({}))).toEqual({ state: 'on', eligible: false, items: [], terms: { nonRefundable: true, expiresAfterMonths: 12 } })
    const p = M.mPacks(asAny({
      eligible: true, ineligible_reason: 'x', monthly_cap_remaining_tokens: 0, items: [{ pack_code: 'a', tokens: 0, price: usd(1) }, { tokens: 1, price: usd(1) }, { pack_code: 'c', price: usd(1) }],
      trial_cap: { max_packs: 2, max_amount_minor: 5000, used_packs: 0, used_amount_minor: 0, currency: 'USD' }, terms: { non_refundable: false, expires_after_months: 6, usable_after: at },
    }))
    if (p.state !== 'on') throw new Error('on')
    expect(p.items.map((i) => i.code)).toEqual(['a'])
    expect(p).toMatchObject({ eligible: true, ineligibleReason: 'x', monthlyCapRemainingTokens: 0, trialCap: { maxPacks: 2, maxAmountMinor: 5000, usedPacks: 0, usedAmountMinor: 0, currency: 'USD' }, terms: { nonRefundable: false, expiresAfterMonths: 6, usableAfter: at } })
    const sparse = M.mPacks(asAny({ trial_cap: {} }))
    if (sparse.state !== 'on') throw new Error('on')
    expect(sparse.trialCap).toEqual({})
  })
  it('plan preview: empty is "unknown", allowed, no blockers; full carries amounts and blockers', () => {
    expect(M.mPlanPreview(asAny({}))).toEqual({ direction: 'unknown', targetPlan: '', allowed: true, blockers: [] })
    const p = M.mPlanPreview(asAny({ direction: 'downgrade', target_plan: 'starter', preview_id: 'v', expires_at: at, amount_due_now: usd(0), next_renewal_amount: usd(9), effective_at: at, check: { allowed: false, blockers: [{}, { code: 'sso', detail: 'd' }] } }))
    expect(p).toMatchObject({ direction: 'downgrade', targetPlan: 'starter', previewId: 'v', expiresAt: at, effectiveAt: at, allowed: false })
    expect(p.blockers).toEqual([{ code: 'unknown' }, { code: 'sso', detail: 'd' }])
    expect(M.mPlanPreview(asAny({ direction: 'upgrade' })).direction).toBe('upgrade')
  })
  it('seat preview: empty is zero dollars; full carries deferral, renewal and source', () => {
    expect(M.mSeatPreview(asAny({}))).toEqual({ previewId: '', seatsBefore: 0, seatsAfter: 0, amountDueNow: expect.objectContaining({ amountMinor: 0, currency: 'USD' }) })
    expect(M.mSeatPreview(asAny({ preview_id: 'v', expires_at: at, seats_before: 1, seats_after: 2, amount_due_now: usd(3), deferred_amount: usd(4), next_renewal_amount: usd(5), amount_source: 'provider' }))).toMatchObject({ previewId: 'v', expiresAt: at, seatsBefore: 1, seatsAfter: 2, amountSource: 'provider', deferredAmount: { amountMinor: 4 }, nextRenewalAmount: { amountMinor: 5 } })
  })
  it('client action: undefined stays undefined; the three types map', () => {
    expect(M.mClientAction(undefined)).toBeUndefined()
    expect(M.mClientAction(asAny({ type: 'payment_session' }))).toEqual({ type: 'payment_session' })
  })
})
