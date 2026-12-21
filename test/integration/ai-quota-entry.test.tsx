// The AI-quota entry points (LLM spec §5.6, §9.2 QUOTA_EXHAUSTED, §10.2): mfe-drafting links to /billing,
// /billing/add-ons and /billing/usage with ?from=ai-quota. The paths are a contract; the banner is context only.
import { describe, expect, it } from '@rstest/core'
import { screen, within } from '@testing-library/react'
import { PlanPage } from '../../src/tenant/presentation/pages/PlanPage'
import { UsagePage } from '../../src/tenant/presentation/pages/UsagePage'
import { AddOnsPage } from '../../src/tenant/presentation/pages/AddOnsPage'
import { TenantRoutes } from '../../src/tenant/app/routes'
import { json, mockApi, renderTenant, startPlatform } from '../fixtures/render'
import { ADMIN } from '../fixtures/platform'

const T = '/v1/tenants/:id'
const sub = { status: 'active', plan: 'pro', interval: 'month', licensed_seats: 50, auto_renew: true, record_version: 3, current_period_end: '2027-01-01T00:00:00Z', unit_price: { amount_minor: 6900, currency: 'USD' }, actions_available: ['change_plan', 'buy_tokens'], open_purchases: [] }
const ent = { plan_code: 'pro', state: 'active', version: 4, model_tier: 'standard', feature_flags: [], limits: { llm_token_quota_monthly: { value: 10_000_000, addon_balance: 0 }, api_request_budget_monthly: { value: null }, api_rate_limit_rps: { value: 20 }, workflow_template_limit: { value: 10 }, tender_limit: { value: null } } }
// period.end is 15 Jan, not the 1st: a date computed client-side from the month would not match.
const usage = { period: { start: '2026-12-15T00:00:00Z', end: '2027-01-15T00:00:00Z', kind: 'monthly' }, freshness: { as_of: '2026-12-20T00:00:00Z', ingest_lag_seconds: 1 }, resources: { llm_tokens: { used: 10_000_000, limit: 10_000_000, remaining: 0, status: 'exceeded', plan_quota: { used: 10_000_000, limit: 10_000_000 }, addon: { used: 0, capacity: 0, balance_remaining: 0, settled_this_period: 0 }, activation: { active: true } }, api_requests: { used: 5, unlimited: true, status: 'unlimited' } } }

function mock() {
  mockApi({ [`GET ${T}/subscription`]: () => json(sub), [`GET ${T}/entitlements`]: () => json(ent), [`GET ${T}/usage`]: () => json(usage), [`GET ${T}/seat-usage`]: () => json({ licensed_seats: 50, active_users: 4, pending_invitations: 0 }), [`GET ${T}/token-packs`]: () => json({ items: [] }), [`GET ${T}/token-addons`]: () => json({ items: [] }), [`GET ${T}`]: () => json({ status: 'active' }) })
}
const FROM = '?from=ai-quota'

describe('?from=ai-quota banner', () => {
  it.each([
    ['/billing', <PlanPage key="p" />],
    ['/billing/usage', <UsagePage key="u" />],
    ['/billing/add-ons', <AddOnsPage key="a" />],
  ])('on %s: says why, shows the reset date from period.end and the token meter, and offers buy and upgrade to an owner', async (path, page) => {
    startPlatform()
    mock()
    renderTenant(page, { route: `${path}${FROM}` })
    const banner = await screen.findByRole('status', { name: /AI generation is paused or refused/ })
    expect(await within(banner).findByText(/Resets on 1\/15\/2027/)).toBeInTheDocument()
    expect(within(banner).getByRole('link', { name: 'Buy tokens' })).toHaveAttribute('href', '/billing/add-ons')
    expect(within(banner).getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', '/billing?change=1')
    expect(within(banner).getByText(/10,000,000/)).toBeInTheDocument() // the meter, from resources.llm_tokens
  })
  it.each([['/billing', <PlanPage key="p" />], ['/billing/usage', <UsagePage key="u" />], ['/billing/add-ons', <AddOnsPage key="a" />]])('on %s: absent without the parameter', async (path, page) => {
    startPlatform()
    mock()
    renderTenant(page, { route: path })
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('status', { name: /AI generation is paused/ })).toBeNull()
  })
  it('without manage:subscription (a member) names who to ask and offers no buy link inside the banner', async () => {
    startPlatform({ permissions: ['read:billing'] })
    mock()
    renderTenant(<UsagePage />, { route: `/billing/usage${FROM}` })
    const banner = await screen.findByRole('status', { name: /AI generation is paused or refused/ })
    expect(within(banner).getByText(/Ask your workspace owner or an admin/)).toBeInTheDocument()
    expect(within(banner).queryByRole('link', { name: 'Buy tokens' })).toBeNull()
  })
  it('an admin (manage:subscription, no change:plan) still gets the links', async () => {
    startPlatform({ permissions: ADMIN })
    mock()
    renderTenant(<PlanPage />, { route: `/billing${FROM}` })
    const banner = await screen.findByRole('status', { name: /AI generation is paused or refused/ })
    expect(within(banner).getByRole('link', { name: 'Buy tokens' })).toBeInTheDocument()
  })
  it('still explains the stop when usage cannot be read, without a date', async () => {
    startPlatform()
    mockApi({ [`GET ${T}/subscription`]: () => json(sub), [`GET ${T}/entitlements`]: () => json(ent), [`GET ${T}/seat-usage`]: () => json({ licensed_seats: 50, active_users: 4, pending_invitations: 0 }), [`GET ${T}`]: () => json({ status: 'active' }) })
    renderTenant(<PlanPage />, { route: `/billing${FROM}` })
    const banner = await screen.findByRole('status', { name: /AI generation is paused or refused/ })
    expect(within(banner).queryByText(/Resets on/)).toBeNull()
  })
})

describe('deep-link contract with mfe-drafting', () => {
  // The catch-all redirects an unknown path to /billing, so each path is told apart by its own heading.
  it.each([['/billing', 'Plan and billing'], ['/billing/usage', 'Usage'], ['/billing/add-ons', 'Token add-ons']])('%s renders its own page, with the query kept', async (path, heading) => {
    startPlatform()
    mock()
    renderTenant(<TenantRoutes />, { route: `${path}${FROM}` })
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
    expect(await screen.findByRole('status', { name: /AI generation is paused or refused/ })).toBeInTheDocument()
  })
})
