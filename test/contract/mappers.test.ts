import { describe, expect, it } from '@rstest/core'
import { mClientAction, mEffectiveSet, mPacks, mPurchase, mSubscription, mUsage } from '../../src/tenant/infrastructure/api/mappers'

describe('mappers: tolerate drift, drop what must not travel', () => {
  it('drops the client_secret of a 3-D Secure action (BIL-API-4): it can never reach state, cache or logs', () => {
    const ca = mClientAction({ type: '3ds', client_secret: 'pi_123_secret_ABC', expires_at: '2026-12-14T00:00:00Z' })
    expect(JSON.stringify(ca)).not.toContain('secret')
    expect(ca).toEqual({ type: '3ds', expiresAt: '2026-12-14T00:00:00Z' })
    const p = mPurchase({ purchase_id: 'x', status: 'requires_action', client_action: { type: '3ds', client_secret: 'pi_secret' } })
    expect(JSON.stringify(p)).not.toContain('pi_secret')
  })
  it('maps an unknown client action type and an unknown purchase status without throwing', () => {
    expect(mClientAction({ type: 'quantum' })?.type).toBe('unknown')
    expect(mPurchase({ purchase_id: 'x', status: 'teleported' }).status).toBe('unknown')
  })
  it('ignores action names it cannot render, keeps the ones it can', () => {
    const s = mSubscription({ status: 'active', actions_available: ['buy_seats', 'launch_rocket', 'cancel'] })
    expect([...s.actions].sort()).toEqual(['buy_seats', 'cancel'])
  })
  it('treats an unknown subscription status as unknown, and auto_renew as true unless explicitly false', () => {
    expect(mSubscription({ status: 'frozen' }).status).toBe('unknown')
    expect(mSubscription({ status: 'active' }).autoRenew).toBe(true)
    expect(mSubscription({ status: 'active', auto_renew: false }).autoRenew).toBe(false)
  })
  it('keeps trial subscriptions as none + trial', () => expect(mSubscription({ status: 'none', trial: true })).toMatchObject({ status: 'none', trial: true }))
  it('never carries Entitlements state to the tenant model, and keeps null limits as unlimited', () => {
    const e = mEffectiveSet({ plan_code: 'pro', state: 'grace_period', version: 4, model_tier: 'premium', limits: { llm_token_quota_monthly: { value: 15, addon_balance: 5 }, tender_limit: {} }, feature_flags: ['sso_enabled'] })
    expect(JSON.stringify(e)).not.toContain('grace_period')
    expect(e.limits.tender_limit?.value).toBeNull()
    expect(e.limits.llm_token_quota_monthly).toEqual({ value: 15, addonBalance: 5 })
    expect(mEffectiveSet({ model_tier: 'ultra' }).modelTier).toBe('unknown')
  })
  it('usage: unlimited wins over a stray limit, settled_this_period is not carried', () => {
    const u = mUsage({ resources: { llm_tokens: { unlimited: true, limit: 5, used: 10, addon: { used: 1, capacity: 2, balance_remaining: 1, settled_this_period: 9 } }, api_requests: { used: 3, limit: 100, status: 'warning' } } })
    expect(u.tokens.limit).toBeNull()
    expect(u.tokens.status).toBe('unlimited')
    expect(JSON.stringify(u)).not.toContain('settled')
    expect(u.api.status).toBe('warning')
  })
  it('packs: a pack without a price is dropped, terms default to non-refundable and 12 months', () => {
    const p = mPacks({ eligible: true, items: [{ pack_code: 'a', tokens: 10, price: { amount_minor: 100, currency: 'USD' } }, { pack_code: 'b', tokens: 10 }] })
    if (p.state !== 'on') throw new Error('expected on')
    expect(p.items.map((i) => i.code)).toEqual(['a'])
    expect(p.terms).toMatchObject({ nonRefundable: true, expiresAfterMonths: 12 })
  })
})
