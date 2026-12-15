import { describe, expect, it } from '@rstest/core'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { PlanPage } from '../../src/tenant/presentation/pages/PlanPage'
import { UsagePage } from '../../src/tenant/presentation/pages/UsagePage'
import { AddOnsPage } from '../../src/tenant/presentation/pages/AddOnsPage'
import { SeatsPage } from '../../src/tenant/presentation/pages/SeatsPage'
import { json, mockApi, mockProblem, READ_ONLY, renderTenant, startPlatform } from '../fixtures/render'

const T = '/v1/tenants/:id'
const activeSub = (extra: Record<string, unknown> = {}) => ({ status: 'active', plan: 'pro', interval: 'month', licensed_seats: 50, auto_renew: true, record_version: 3, current_period_end: '2027-01-01T00:00:00Z', unit_price: { amount_minor: 6900, currency: 'USD' }, actions_available: ['change_plan', 'cancel', 'buy_seats'], open_purchases: [], ...extra })
const ent = { plan_code: 'pro', state: 'grace_period', version: 4, model_tier: 'standard', custom_branding: 'logo', feature_flags: ['sso_enabled'], limits: { llm_token_quota_monthly: { value: 15_000_000, addon_balance: 5_000_000 }, api_request_budget_monthly: { value: null }, api_rate_limit_rps: { value: 20 }, workflow_template_limit: { value: 10 }, tender_limit: { value: null } } }
const usage = { period: { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z', kind: 'monthly' }, freshness: { as_of: '2026-12-14T00:00:00Z', ingest_lag_seconds: 1 }, resources: { llm_tokens: { used: 12_000_000, limit: 15_000_000, remaining: 3_000_000, status: 'warning', plan_quota: { used: 10_000_000, limit: 10_000_000 }, addon: { used: 2_000_000, capacity: 5_000_000, balance_remaining: 3_000_000, settled_this_period: 7 }, activation: { active: true } }, api_requests: { used: 5, unlimited: true, status: 'unlimited' } } }
const seatUsage = { licensed_seats: 50, active_users: 40, pending_invitations: 3 }

function mockPlan(sub: Record<string, unknown>) {
  mockApi({
    [`GET ${T}/subscription`]: () => json(sub), [`GET ${T}/entitlements`]: () => json(ent), [`GET ${T}/usage`]: () => json(usage), [`GET ${T}/seat-usage`]: () => json(seatUsage), [`GET ${T}`]: () => json({ status: 'active' }),
  })
}

describe('PlanPage', () => {
  it('shows the server-offered actions only, the unlimited word, the add-on split, and never the entitlement state', async () => {
    mockPlan(activeSub())
    renderTenant(<PlanPage />)
    expect(await screen.findByRole('button', { name: 'Change plan' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Cancel subscription' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Resume subscription' })).toBeNull() // not in actions_available
    expect(await screen.findByText(/10,000,000 plan \+ 5,000,000 add-on/)).toBeInTheDocument()
    expect(screen.getAllByText('Unlimited').length).toBeGreaterThan(0)
    expect(screen.queryByText(/grace_period/i)).toBeNull()
    expect(screen.getByTestId('status-chip')).toHaveTextContent('Active')
  })
  it('says "Ends on" for auto-renew off and offers Resume, not Cancel', async () => {
    mockPlan(activeSub({ auto_renew: false, actions_available: ['resume', 'change_plan'] }))
    renderTenant(<PlanPage />)
    expect(await screen.findByRole('button', { name: 'Resume subscription' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Cancel subscription' })).toBeNull()
    expect(screen.getByTestId('status-chip').textContent).toMatch(/^Ends on /)
  })
  it('in a trial shows the trial card and Upgrade for the owner', async () => {
    mockPlan({ status: 'none', trial: true, actions_available: ['start_subscription'] })
    renderTenant(<PlanPage />)
    expect(await screen.findByTestId('trial-card')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Upgrade' })).toBeInTheDocument()
  })
  it('in a trial an admin is told to ask the owner', async () => {
    mockPlan({ status: 'none', trial: true, actions_available: [] })
    renderTenant(<PlanPage />)
    expect(await screen.findByText('Ask the workspace owner to upgrade.')).toBeInTheDocument()
  })
  it('read-only disables every control but Reactivate (COM-UX-12)', async () => {
    startPlatform({ context: READ_ONLY })
    mockPlan(activeSub({ status: 'cancelled', actions_available: ['change_plan', 'reactivate', 'cancel'] }))
    renderTenant(<PlanPage />)
    const change = await screen.findByRole('button', { name: 'Change plan' })
    expect(change).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel subscription' })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Reactivate' })).not.toHaveClass('btn-disabled')
  })
  it('one failing section never blanks the page: a failed entitlements read shows a panel with Retry', async () => {
    mockApi({
      [`GET ${T}/subscription`]: () => json(activeSub()), [`GET ${T}/entitlements`]: () => mockProblem('platform/unavailable' as never, { status: 503, errorCode: 'ENTITLEMENTS_UNAVAILABLE' } as never),
      [`GET ${T}/usage`]: () => json(usage), [`GET ${T}/seat-usage`]: () => json(seatUsage), [`GET ${T}`]: () => json({ status: 'active' }),
    })
    renderTenant(<PlanPage />)
    expect(await screen.findByRole('button', { name: 'Change plan' })).toBeInTheDocument()
    expect(await screen.findByTestId('problem-panel')).toHaveTextContent(/couldn't check your plan/i)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
  it('shows "limits are being set up" when there is no entitlement snapshot yet', async () => {
    mockApi({ [`GET ${T}/subscription`]: () => json(activeSub()), [`GET ${T}/entitlements`]: () => mockProblem('platform/not-found' as never, { status: 404, errorCode: 'NOT_FOUND' } as never), [`GET ${T}/usage`]: () => json(usage), [`GET ${T}/seat-usage`]: () => json(seatUsage), [`GET ${T}`]: () => json({ status: 'active' }) })
    renderTenant(<PlanPage />)
    expect(await screen.findByText('Your limits are being set up.')).toBeInTheDocument()
  })
})

describe('UsagePage', () => {
  it('shows the split bar text, resets in UTC, and hides settled_this_period', async () => {
    mockApi({ [`GET ${T}/usage`]: () => json(usage) })
    renderTenant(<UsagePage />)
    expect(await screen.findByText(/Plan 10,000,000 used · add-on 2,000,000 used · 3,000,000 add-on tokens left/)).toBeInTheDocument()
    expect(screen.getByText('The month resets at 00:00 UTC.')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/settled/i)
    expect(screen.getByText(/more than 80%/i)).toBeInTheDocument()
  })
  it('treats TENANT_NOT_METERED as zero usage, not as an error', async () => {
    mockApi({ [`GET ${T}/usage`]: () => mockProblem('platform/not-found' as never, { status: 404, errorCode: 'TENANT_NOT_METERED' } as never) })
    renderTenant(<UsagePage />)
    await waitFor(() => expect(screen.getAllByTestId('meter-text').length).toBe(2))
    expect(screen.queryByTestId('problem-panel')).toBeNull()
  })
  it('says usage may lag when ingest lag is over five minutes', async () => {
    mockApi({ [`GET ${T}/usage`]: () => json({ ...usage, freshness: { as_of: 'x', ingest_lag_seconds: 301 } }) })
    renderTenant(<UsagePage />)
    expect(await screen.findByText('Usage may lag a few minutes.')).toBeInTheDocument()
  })
})

describe('AddOnsPage', () => {
  const packs = { eligible: true, items: [{ pack_code: 'p10', tokens: 10_000_000, price: { amount_minor: 4000, currency: 'USD' } }], terms: { non_refundable: true, expires_after_months: 12 } }
  it('says add-ons are not available yet when the routes are switched off (404 ROUTE_NOT_FOUND), without an error', async () => {
    mockApi({ [`GET ${T}/subscription`]: () => json(activeSub({ actions_available: [] })), [`GET ${T}/token-packs`]: () => mockProblem('platform/not-found' as never, { status: 404, errorCode: 'ROUTE_NOT_FOUND' } as never), [`GET ${T}/usage`]: () => json(usage), [`GET ${T}/token-addons/purchases`]: () => json({ items: [] }) })
    renderTenant(<AddOnsPage />)
    expect(await screen.findByText("Token add-ons aren't available yet.")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Buy/ })).toBeNull()
  })
  it('keeps Buy disabled until a pack is chosen and the terms are accepted, then sends accept_terms', async () => {
    let sent: Request | undefined
    mockApi({
      [`GET ${T}/subscription`]: () => json(activeSub({ actions_available: ['buy_token_addon'] })), [`GET ${T}/token-packs`]: () => json(packs), [`GET ${T}/usage`]: () => json(usage), [`GET ${T}/token-addons/purchases`]: () => json({ items: [] }),
      [`POST ${T}/token-addons/purchases`]: (req) => { sent = req.clone(); return json({ purchase_id: 'pu1', status: 'pending_payment', kind: 'addon' }, 202) },
      [`GET ${T}/token-addons/purchases/:purchase_id`]: () => json({ purchase_id: 'pu1', status: 'pending_payment' }),
    })
    const user = userEvent.setup()
    renderTenant(<AddOnsPage />)
    const buy = await screen.findByRole('button', { name: /^Buy/ })
    expect(buy).toBeDisabled()
    await user.click(screen.getByRole('radio'))
    expect(buy).toBeDisabled() // terms not accepted
    expect(screen.getByRole('checkbox', { name: /accept these terms/i })).not.toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: /accept these terms/i }))
    await user.click(await screen.findByRole('button', { name: /Buy for \$40\.00/ }))
    await waitFor(() => expect(sent).toBeDefined())
    expect(await sent?.json()).toEqual({ pack_code: 'p10', pack_quantity: 1, accept_terms: true })
    // The Idempotency-Key header is asserted in test/contract/adapters.test.ts: the DOM test environment's fetch shim drops SDK-set headers.
    expect(await screen.findByTestId('purchase-tracker')).toHaveAttribute('data-state', 'processing')
  })
  it('shows the ineligibility reason instead of a Buy form (trial, not the owner)', async () => {
    mockApi({ [`GET ${T}/subscription`]: () => json({ status: 'none', trial: true, actions_available: [] }), [`GET ${T}/token-packs`]: () => json({ ...packs, eligible: false, ineligible_reason: 'owner_only' }), [`GET ${T}/usage`]: () => json(usage), [`GET ${T}/token-addons/purchases`]: () => json({ items: [] }) })
    renderTenant(<AddOnsPage />)
    expect(await screen.findByText('During your trial only the workspace owner can buy tokens.')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).toBeNull()
  })
})

describe('SeatsPage: buying seats', () => {
  const preview = (id: string, due: number) => ({ preview_id: id, seats_before: 50, seats_after: 51, amount_due_now: { amount_minor: due, currency: 'USD' }, expires_at: new Date(Date.now() + 600_000).toISOString() })
  function setup(post: (req: Request) => Response, previews: Response[]) {
    let i = 0
    mockApi({
      [`GET ${T}/subscription`]: () => json(activeSub()), [`GET ${T}`]: () => json({}), [`GET ${T}/seat-usage`]: () => json(seatUsage), [`GET ${T}/subscription/seats/purchases`]: () => json({ items: [] }),
      [`POST ${T}/subscription/seats/preview`]: () => (previews[Math.min(i++, previews.length - 1)] as Response).clone(), [`POST ${T}/subscription/seats/purchases`]: post,
    })
  }
  it('on a stale preview, fetches a new one and shows the new amount before asking again', async () => {
    const sent: Request[] = []
    setup((req) => { sent.push(req.clone()); return mockProblem('platform/conflict' as never, { status: 409, errorCode: 'PREVIEW_STALE' } as never) }, [json(preview('p1', 2300)), json(preview('p2', 2500))])
    const user = userEvent.setup()
    renderTenant(
      <Routes><Route path="/billing/seats" element={<SeatsPage />} /></Routes>, { route: '/billing/seats?buy=1' },
    )
    await user.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    await screen.findByText(/price changed/i)
    expect(await sent[0]?.json()).toEqual({ add_seats: 1, preview_id: 'p1' })
    await user.click(screen.getByRole('button', { name: 'Get a new quote' }))
    expect(await screen.findByRole('button', { name: 'Pay $25.00' })).toBeInTheDocument()
    expect(sent).toHaveLength(1) // nothing is resent without another click
  })
  it('on an unknown outcome (timeout/5xx) never says "nothing was charged"', async () => {
    setup(() => json({ title: 'boom', status: 500, errorCode: 'INTERNAL' }, 500, { 'content-type': 'application/problem+json' }), [json(preview('p1', 2300))])
    const user = userEvent.setup()
    renderTenant(<Routes><Route path="/billing/seats" element={<SeatsPage />} /></Routes>, { route: '/billing/seats?buy=1' })
    await user.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    const msg = await screen.findByText(/could not confirm whether this went through/i)
    expect(msg).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/nothing was charged/i)
  })
  it('after a confirmed purchase shows "activating" and never a pay control', async () => {
    mockApi({
      [`GET ${T}/subscription`]: () => json(activeSub()), [`GET ${T}`]: () => json({}), [`GET ${T}/seat-usage`]: () => json(seatUsage), [`GET ${T}/subscription/seats/purchases`]: () => json({ items: [] }),
      [`POST ${T}/subscription/seats/preview`]: () => json(preview('p1', 2300)), [`POST ${T}/subscription/seats/purchases`]: () => json({ purchase_id: 'sp1', status: 'confirmed', seats_after: 51, kind: 'seats' }, 202),
    })
    const user = userEvent.setup()
    renderTenant(<Routes><Route path="/billing/seats" element={<SeatsPage />} /></Routes>, { route: '/billing/seats?buy=1' })
    await user.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    const tracker = await screen.findByTestId('purchase-tracker')
    expect(tracker).toHaveAttribute('data-state', 'paid_activating')
    expect(within(tracker).getByText(/Payment received — activating/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Pay / })).toBeNull()
  })
})
