import { describe, expect, it } from '@rstest/core'
import { activationDone, buildLimitRows, buySeatsPrefill, cancellationKey, canAct, clampBuySeats, hiddenInReadOnly, meterState, minSeats, planBase, planDirection, trialLayout } from '../../src/tenant/domain/rules'
import type { Action, EffectiveSet, Subscription, Usage } from '../../src/tenant/domain/types'

const sub = (o: Partial<Subscription> & { actions?: Action[] }): Subscription => ({ status: 'active', trial: false, autoRenew: true, openPurchases: [], collectionPaused: false, ...o, actions: new Set(o.actions ?? []) })

describe('canAct: the server decides (COM-UX-1) and read-only disables all but reactivate (COM-UX-12)', () => {
  const all: Action[] = ['start_subscription', 'change_plan', 'buy_seats', 'schedule_reduction', 'buy_token_addon', 'cancel', 'resume', 'reactivate', 'update_payment_method', 'view_invoices', 'edit_billing_contact']
  it('offers only what actions_available lists', () => {
    const s = sub({ actions: ['buy_seats'] })
    for (const a of all) expect(canAct(s, a, false)).toBe(a === 'buy_seats')
  })
  it('offers nothing without a subscription', () => expect(canAct(undefined, 'buy_seats', false)).toBe(false))
  it('in read-only, only reactivate stays enabled', () => {
    const s = sub({ status: 'cancelled', actions: all })
    for (const a of all) expect(canAct(s, a, true)).toBe(a === 'reactivate')
  })
  it('hides the two controls AuthZ denies in read-only', () => {
    expect(hiddenInReadOnly('edit_billing_contact')).toBe(true)
    expect(hiddenInReadOnly('update_payment_method')).toBe(true)
    expect(hiddenInReadOnly('buy_seats')).toBe(false)
  })
})

describe('meters and limits', () => {
  it('unlimited is its own state, never a percentage (COM-UX-7)', () => expect(meterState(5_000_000, null)).toBe('unlimited'))
  it('warns at 80% and stops at 100%', () => {
    expect(meterState(79, 100)).toBe('ok')
    expect(meterState(80, 100)).toBe('warning')
    expect(meterState(100, 100)).toBe('exceeded')
    expect(meterState(1, 0)).toBe('exceeded')
  })
  it('plan base excludes the add-on balance, and unlimited stays unlimited', () => {
    expect(planBase(15_000_000, 5_000_000)).toBe(10_000_000)
    expect(planBase(null, 5)).toBeNull()
    expect(planBase(100, undefined)).toBe(100)
  })
})

describe('seats', () => {
  it('minimum is active + pending, at least 1', () => {
    expect(minSeats({ activeUsers: 4, pendingInvitations: 2 })).toBe(6)
    expect(minSeats({ activeUsers: 0, pendingInvitations: 0 })).toBe(1)
  })
  it('the seat-full hand-off prefills the shortfall plus one, at least 1', () => {
    expect(buySeatsPrefill({ licensedSeats: 50, activeUsers: 50, pendingInvitations: 0 }, 50)).toBe(1)
    expect(buySeatsPrefill({ licensedSeats: 50, activeUsers: 49, pendingInvitations: 4 }, 50)).toBe(4)
    expect(buySeatsPrefill({ licensedSeats: 50, activeUsers: 10, pendingInvitations: 0 }, 50)).toBe(1)
  })
  it('clamps to 1-1000 per purchase and 100000 in total', () => {
    expect(clampBuySeats(0, 10)).toBe(1)
    expect(clampBuySeats(5000, 10)).toBe(1000)
    expect(clampBuySeats(1000, 99_500)).toBe(500)
    expect(clampBuySeats(Number.NaN, 10)).toBe(1)
    expect(clampBuySeats(2.9, 10)).toBe(2)
  })
})

describe('plans', () => {
  it('ranks starter < pro < enterprise and defers unknown plans to the server', () => {
    expect(planDirection('starter', 'pro')).toBe('upgrade')
    expect(planDirection('enterprise', 'pro')).toBe('downgrade')
    expect(planDirection('pro', 'pro')).toBe('same')
    expect(planDirection('custom', 'pro')).toBe('ask-server')
    expect(planDirection(undefined, 'pro')).toBe('ask-server')
  })
  it('is a trial layout only for none + trial', () => {
    expect(trialLayout({ status: 'none', trial: true })).toBe(true)
    expect(trialLayout({ status: 'none', trial: false })).toBe(false)
    expect(trialLayout({ status: 'active', trial: true })).toBe(false)
  })
})

describe('cancellation reasons (COM-UX-13)', () => {
  it('maps only the three known reasons; everything else is generic', () => {
    expect(cancellationKey('dunning_exhausted')).toBe('cancel.dunning')
    expect(cancellationKey('customer')).toBe('cancel.customer')
    expect(cancellationKey('auto_renew_off')).toBe('cancel.autoRenewOff')
    expect(cancellationKey('operator_reversal')).toBe('cancel.generic')
    expect(cancellationKey('something free text')).toBe('cancel.generic')
    expect(cancellationKey(undefined)).toBe('cancel.generic')
  })
})

describe('activation: paid is not in force (spec §2.5)', () => {
  const usage = (limit: number | null, active: boolean): Usage => ({ tokens: { used: 0, limit, remaining: null, status: 'ok', activation: { active } }, api: { used: 0, limit: null, remaining: null, status: 'ok' }, ingestLagSeconds: 0 })
  it('seats: in force when licensed seats reach seats_after', () => {
    expect(activationDone({ kind: 'seats', seatsAfter: 51, licensedSeats: 50 })).toBe(false)
    expect(activationDone({ kind: 'seats', seatsAfter: 51, licensedSeats: 51 })).toBe(true)
  })
  it('add-on: needs activation.active AND a limit above the one read before the purchase', () => {
    expect(activationDone({ kind: 'addon', limitBefore: 1000, usage: usage(1000, true) })).toBe(false)
    expect(activationDone({ kind: 'addon', limitBefore: 1000, usage: usage(11_000, false) })).toBe(false)
    expect(activationDone({ kind: 'addon', limitBefore: 1000, usage: usage(11_000, true) })).toBe(true)
    expect(activationDone({ kind: 'addon', limitBefore: null, usage: usage(null, true) })).toBe(false)
  })
  it('plan change: active, new plan, and the entitlements version has risen', () => {
    const ent = (v: number): EffectiveSet => ({ planCode: 'pro', version: v, limits: {}, featureFlags: new Set(), modelTier: 'standard', customBranding: 'none', addonEligibility: {} })
    const s = sub({ plan: 'pro' })
    expect(activationDone({ kind: 'plan', targetPlan: 'pro', sub: s, entVersionBefore: 3, ent: ent(3) })).toBe(false)
    expect(activationDone({ kind: 'plan', targetPlan: 'pro', sub: s, entVersionBefore: 3, ent: ent(4) })).toBe(true)
    expect(activationDone({ kind: 'plan', targetPlan: 'enterprise', sub: s, entVersionBefore: 3, ent: ent(4) })).toBe(false)
    expect(activationDone({ kind: 'plan', targetPlan: 'pro', sub: sub({ plan: 'pro', status: 'past_due' }), entVersionBefore: 3, ent: ent(4) })).toBe(false)
  })
})

describe('limit rows (spec §6 F1)', () => {
  it('shows the add-on split and leaves unavailable "used" counts out', () => {
    const ent: EffectiveSet = { planCode: 'pro', version: 1, limits: { llm_token_quota_monthly: { value: 15, addonBalance: 5 }, api_request_budget_monthly: { value: null }, api_rate_limit_rps: { value: 20 }, workflow_template_limit: { value: 10 }, tender_limit: { value: null } }, featureFlags: new Set(['sso_enabled']), modelTier: 'premium', customBranding: 'logo', addonEligibility: {} }
    const rows = buildLimitRows(ent, undefined, undefined, 50)
    const by = (k: string) => rows.find((r) => r.key === k)
    expect(by('tokens')).toMatchObject({ limit: 15, base: 10, addon: 5 })
    expect(by('tokens')?.used).toBeUndefined()
    expect(by('apiRequests')?.limit).toBeNull()
    expect(by('workflowTemplates')?.used).toBeUndefined()
    expect(by('sso')?.text).toBe('included')
    expect(by('branding')?.text).toBe('logo')
    expect(rows).toHaveLength(9)
  })
  it('lists no entitlement-driven rows before the limits are known', () => {
    expect(buildLimitRows(undefined, undefined, undefined, 5).map((r) => r.key)).not.toContain('sso')
  })
})
