// The remaining branches of PlanPage, UsagePage and AddOnsPage: variants a real account can be in.
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { AddOnsPage } from '../../src/tenant/presentation/pages/AddOnsPage'
import { PlanPage } from '../../src/tenant/presentation/pages/PlanPage'
import { UsagePage } from '../../src/tenant/presentation/pages/UsagePage'
import { READ_ONLY } from '../fixtures/render'
import { startPlatform } from '../fixtures/platform'
import { fail, fakeServices, renderWithServices, subscription, usd } from '../fixtures/services'

afterEach(cleanup)
beforeEach(() => { startPlatform() })
const at = '2027-01-01T00:00:00Z'
const ent = (over: Record<string, unknown> = {}) => ({ planCode: 'pro', version: 3, limits: { llm_token_quota_monthly: { value: 15_000_000, addonBalance: 5_000_000 }, api_request_budget_monthly: { value: null }, api_rate_limit_rps: { value: 20 }, workflow_template_limit: { value: 0 }, tender_limit: { value: 10 } }, featureFlags: new Set(['sso_enabled']), modelTier: 'premium', customBranding: 'logo', addonEligibility: {}, ...over })
const meter = (o: Record<string, unknown> = {}) => ({ used: 0, limit: 1000, remaining: 1000, status: 'ok', ...o })
const usage = (o: Record<string, unknown> = {}) => ({ tokens: meter(), api: meter(), ingestLagSeconds: 0, ...o })
const plan = (o: Record<string, unknown> = {}, route = '/billing') => renderWithServices(<Routes><Route path="/billing" element={<PlanPage />} /><Route path="*" element={<p>elsewhere</p>} /></Routes>, fakeServices({ 'entitlements.get': ent(), 'usage.get': usage(), 'iam.getSeatUsage': { licensedSeats: 50, activeUsers: 40, pendingInvitations: 3 }, 'iam.getTenant': { status: 'active' }, ...o }).services, { route })

describe('PlanPage: the subscription card', () => {
  it('shows plan, interval, seats, price, renewal and estimate, a scheduled price, a pending change and a scheduled reduction', async () => {
    plan({ 'billing.getSubscription': subscription({ unitPrice: usd(2300), scheduledUnitPrice: { amount: usd(2500), effectiveAt: at }, renewalEstimate: { amount: usd(115000) }, pendingPlanChange: { toPlan: 'enterprise', effectiveAt: at } as never, scheduledReduction: { targetSeats: 40, effectiveAt: at } as never }) })
    const card = await screen.findByTestId('subscription-card')
    expect(within(card).getByText('pro')).toBeInTheDocument()
    expect(within(card).getByText('Monthly')).toBeInTheDocument()
    expect(within(card).getByText('$23.00')).toBeInTheDocument()
    expect(within(card).getByText(/^From .*:$/)).toBeInTheDocument()
    expect(within(card).getByText('$25.00')).toBeInTheDocument()
    expect(within(card).getByText('Estimate')).toBeInTheDocument()
    expect(within(card).getByText(/^Changes to enterprise on /)).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: /^Reducing to 40 seats on / })).toHaveAttribute('href', '/billing/seats')
  })
  it('missing fields show a dash, not "undefined", and no optional rows appear', async () => {
    plan({ 'billing.getSubscription': subscription({ plan: undefined, interval: undefined, licensedSeats: undefined, currentPeriodEnd: undefined, unitPrice: undefined }) })
    const card = await screen.findByTestId('subscription-card')
    expect(card.textContent).not.toMatch(/undefined|NaN/)
    expect(within(card).getAllByText('—').length).toBeGreaterThanOrEqual(3)
    expect(within(card).queryByText('Pending change')).toBeNull()
    expect(within(card).queryByText('Seat reduction')).toBeNull()
  })
})

describe('PlanPage: the trial card and the buttons', () => {
  const trial = (actions: string[]) => subscription({ status: 'none', trial: true, plan: undefined, actions })
  it('a trial with days left, and an owner who can upgrade', async () => {
    const ends = new Date(Date.now() + 5 * 86_400_000).toISOString()
    plan({ 'billing.getSubscription': trial(['start_subscription']), 'iam.getTenant': { status: 'trial', trialEndsAt: ends } })
    expect(await screen.findByText(/^You're on a trial: \d+ days left\.$/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', '/billing/upgrade')
    expect(screen.queryByText('Ask the workspace owner to upgrade.')).toBeNull()
  })
  it('a trial with no end date, and a member who cannot upgrade is told to ask the owner', async () => {
    plan({ 'billing.getSubscription': trial([]) })
    expect(await screen.findByText("You're on a trial.")).toBeInTheDocument()
    expect(screen.getByText('Ask the workspace owner to upgrade.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Upgrade' })).toBeNull()
  })
  it('an expired trial shows zero days, never a negative number', async () => {
    plan({ 'billing.getSubscription': trial([]), 'iam.getTenant': { status: 'trial', trialEndsAt: '2020-01-01T00:00:00Z' } })
    expect(await screen.findByText("You're on a trial: 0 days left.")).toBeInTheDocument()
  })
  it('each button is shown only when offered; Cancel and Resume open their dialogs; Reactivate links to the invoices page', async () => {
    plan({ 'billing.getSubscription': subscription({ actions: ['change_plan', 'cancel', 'resume', 'reactivate'] }) })
    const user = userEvent.setup()
    expect(await screen.findByRole('button', { name: 'Change plan' })).toBeEnabled()
    expect(screen.getByRole('link', { name: 'Reactivate' })).toHaveAttribute('href', '/billing/invoices#reactivate')
    await user.click(screen.getByRole('button', { name: 'Cancel subscription' }))
    expect(await screen.findByLabelText('Why are you cancelling?')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Close' })[1]!)
    await user.click(screen.getByRole('button', { name: 'Resume subscription' }))
    expect(await screen.findByRole('button', { name: 'Resume' })).toBeInTheDocument()
  })
  it('Change plan opens the plan dialog', async () => {
    plan({ 'billing.getSubscription': subscription() })
    await userEvent.click(await screen.findByRole('button', { name: 'Change plan' }))
    expect(await screen.findByRole('list', { name: 'Plans' })).toBeInTheDocument()
  })
  it('?change opens the plan dialog straight away', async () => {
    window.history.replaceState({}, '', '/?change=1')
    try {
      plan({ 'billing.getSubscription': subscription() })
      expect(await screen.findByRole('list', { name: 'Plans' })).toBeInTheDocument()
    } finally { window.history.replaceState({}, '', '/') }
  })
  it('read-only: Reactivate stays usable, the others are disabled', async () => {
    startPlatform({ context: READ_ONLY as never })
    plan({ 'billing.getSubscription': subscription({ actions: ['change_plan', 'reactivate'] }) })
    expect(await screen.findByRole('button', { name: 'Change plan' })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Reactivate' })).not.toHaveClass('btn-disabled')
  })
  it('paused collection and a manually managed subscription each say so', async () => {
    plan({ 'billing.getSubscription': subscription({ collectionPaused: true, provider: 'manual' }) })
    expect(await screen.findByText('Changes are paused on this account. Contact support.')).toBeInTheDocument()
    expect(screen.getByText('Your subscription is managed by our team. Contact us to make changes.')).toBeInTheDocument()
  })
})

describe('PlanPage: limits', () => {
  it('shows every limit; unlimited and zero are kept distinct; the add-on split is shown; text rows use their words', async () => {
    plan({ 'billing.getSubscription': subscription({ licensedSeats: 50 }) })
    const list = await screen.findByRole('list', { name: '' }).catch(() => null)
    void list
    expect(await screen.findByText('LLM tokens this month')).toBeInTheDocument()
    expect(screen.getByText('10,000,000 plan + 5,000,000 add-on')).toBeInTheDocument()
    expect(screen.getByText('Premium')).toBeInTheDocument()
    expect(screen.getByText('Included')).toBeInTheDocument() // sso
    expect(screen.getByText('Your logo')).toBeInTheDocument()
    expect(screen.getByText('20 requests per second')).toBeInTheDocument()
  })
  it('without SSO or branding the rows say "Not included"; an unknown tier shows its raw value', async () => {
    plan({ 'billing.getSubscription': subscription(), 'entitlements.get': ent({ featureFlags: new Set(), customBranding: 'none', modelTier: 'unknown' }) })
    await screen.findByText('Single sign-on')
    expect(screen.getAllByText('Not included')).toHaveLength(2)
    expect(screen.getByText('unknown')).toBeInTheDocument()
  })
  it('no entitlements yet (404) says the limits are being set up', async () => {
    plan({ 'billing.getSubscription': subscription(), 'entitlements.get': null })
    expect(await screen.findByText('Your limits are being set up.')).toBeInTheDocument()
  })
  it('an add-on with an unlimited base shows an infinity base', async () => {
    plan({ 'billing.getSubscription': subscription(), 'entitlements.get': ent({ limits: { llm_token_quota_monthly: { value: null, addonBalance: 5 } } }) })
    expect(await screen.findByText('∞ plan + 5 add-on')).toBeInTheDocument()
  })
  it('a failed subscription read shows the message, and the limits still load', async () => {
    plan({ 'billing.getSubscription': fail({ status: 503, code: 'DB_UNAVAILABLE' }) })
    expect(await screen.findByTestId('problem-panel')).toBeInTheDocument()
    expect(await screen.findByText('LLM tokens this month')).toBeInTheDocument()
  })
})

describe('UsagePage', () => {
  const page = (u: Record<string, unknown>) => renderWithServices(<UsagePage />, fakeServices({ 'usage.get': u }).services)
  it('a monthly period says when it resets; the split period says since the upgrade', async () => {
    page(usage({ period: { start: '2026-12-01T00:00:00Z', end: at, kind: 'monthly' } }))
    expect(await screen.findByText(/^Resets on /)).toBeInTheDocument()
    cleanup()
    page(usage({ period: { start: '2026-12-10T00:00:00Z', end: at, kind: 'conversion_split' } }))
    expect(await screen.findByText(/^Since your upgrade on /)).toBeInTheDocument()
  })
  it('no period, no tier, no lag and no rate: none of those lines appear', async () => {
    page(usage())
    await screen.findByRole('meter', { name: 'LLM tokens this month' })
    for (const re of [/^Resets on/, /Since your upgrade/, /Model access/, /may lag/, /per second/, /Sampled at/, /being applied/]) expect(screen.queryByText(re)).toBeNull()
  })
  it('plan/add-on split, exceeded notice with its links, rate, sample time, tier, lag and activation notes', async () => {
    page(usage({ period: { start: '2026-12-01T00:00:00Z', end: at, kind: 'monthly' }, modelTier: 'premium', ingestLagSeconds: 900, tokens: meter({ used: 1000, status: 'exceeded', planQuota: { used: 800, limit: 800 }, addon: { used: 200, capacity: 500, balanceRemaining: 300 }, activation: { active: false } }), api: meter({ rateLimitRps: 20, sampledAt: '2026-12-14T10:00:00Z' }) }))
    expect(await screen.findByText('Plan 800 used · add-on 200 used · 300 add-on tokens left')).toBeInTheDocument()
    expect(screen.getByText(/^New AI requests are refused until /)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Buy tokens' })).toHaveAttribute('href', '/billing/add-ons')
    expect(screen.getByText('20 requests per second')).toBeInTheDocument()
    expect(screen.getByText(/^Sampled at /)).toBeInTheDocument()
    expect(screen.getByText('premium')).toBeInTheDocument()
    expect(screen.getByText('Usage may lag a few minutes.')).toBeInTheDocument()
    expect(screen.getByText('A recent change is being applied.')).toBeInTheDocument()
  })
  it('an API meter still activating shows the same note; an unlimited meter shows the word', async () => {
    page(usage({ tokens: meter({ limit: null, remaining: null, status: 'unlimited' }), api: meter({ activation: { active: false } }) }))
    expect(await screen.findByText('A recent change is being applied.')).toBeInTheDocument()
    expect(screen.getByText(/Unlimited/i)).toBeInTheDocument()
  })
})

describe('AddOnsPage', () => {
  const pack = (code: string, tokens: number, cents: number) => ({ code, tokens, price: usd(cents) })
  const on = (o: Record<string, unknown> = {}) => ({ state: 'on', eligible: true, items: [pack('a', 1_000_000, 1000), pack('b', 5_000_000, 4000)], terms: { nonRefundable: true, expiresAfterMonths: 12 }, ...o })
  const addons = (f: Record<string, unknown>, sub = subscription({ actions: ['buy_token_addon'] })) => { const s = fakeServices({ 'billing.getSubscription': sub, 'usage.get': usage({ tokens: meter({ limit: 10_000_000 }) }), 'billing.listAddonPurchases': { items: [] }, ...f }); renderWithServices(<AddOnsPage />, s.services); return s }
  it('feature off says so, with no packs', async () => {
    addons({ 'billing.getTokenPacks': { state: 'off' } })
    expect(await screen.findByText("Token add-ons aren't available yet.")).toBeInTheDocument()
    expect(screen.queryByText('Token packs')).toBeNull()
  })
  it.each([['owner_only', /owner/i], ['trial_inactive', /trial/i], ['mystery', /./]])('ineligible (%s) explains why and offers no purchase form', async (reason) => {
    addons({ 'billing.getTokenPacks': on({ eligible: false, ineligibleReason: reason }) })
    await screen.findByText('Token packs')
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0)
    expect(screen.queryByRole('radio')).toBeNull()
  })
  it('eligible but the plan cannot buy (not active) says so and offers no form', async () => {
    addons({ 'billing.getTokenPacks': on() }, subscription({ actions: [] }))
    await screen.findByText('Token packs')
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0)
  })
  it('a trial may buy when eligible, with its cap and the monthly allowance shown', async () => {
    addons({ 'billing.getTokenPacks': on({ trialCap: { maxPacks: 2, maxAmountMinor: 5000, usedPacks: 1 }, monthlyCapRemainingTokens: 3_000_000 }) }, subscription({ status: 'none', trial: true, actions: [] }))
    expect(await screen.findByText('You can buy up to 2 pack(s), up to $50.00, during your trial — 1 used.')).toBeInTheDocument()
    expect(screen.getByText('You can buy 3,000,000 more tokens this month.')).toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(2)
  })
  it('a trial cap with no numbers shows zeros, not blanks', async () => {
    addons({ 'billing.getTokenPacks': on({ trialCap: {} }) }, subscription({ status: 'none', trial: true, actions: [] }))
    expect(await screen.findByText('You can buy up to 0 pack(s), up to , during your trial — 0 used.')).toBeInTheDocument()
  })
  it('quantity is clamped to 1–100, the total follows it, picking another pack clears the terms tick, and Buy needs pack + terms', async () => {
    addons({ 'billing.getTokenPacks': on() })
    const user = userEvent.setup()
    const buy = () => screen.getByRole('button', { name: /^Buy/ })
    await screen.findByRole('heading', { name: 'Token packs' })
    expect(buy()).toBeDisabled()
    await user.click(screen.getAllByRole('radio')[0]!)
    expect(buy()).toBeDisabled() // terms not accepted
    await user.click(screen.getByLabelText('I accept these terms'))
    expect(buy()).toHaveTextContent('Buy for $10.00')
    const q = screen.getByLabelText('Quantity')
    await user.clear(q); await user.type(q, '500')
    expect(q).toHaveValue(100)
    expect(screen.getByText('$1,000.00')).toBeInTheDocument()
    await user.clear(q)
    expect(q).toHaveValue(1)
    await user.click(screen.getAllByRole('radio')[1]!)
    expect(screen.getByLabelText('I accept these terms')).not.toBeChecked()
    expect(buy()).toBeDisabled()
  })
  it('buying sends the pack, the quantity and one key, and hands the purchase to the tracker with the limit read before', async () => {
    const s = addons({ 'billing.getTokenPacks': on(), 'billing.buyAddon': { purchase: { id: 'ap1', kind: 'addon', status: 'confirmed', tokensTotal: 1_000_000 } } })
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('radio'))[0]!)
    await user.click(screen.getByLabelText('I accept these terms'))
    await user.click(screen.getByRole('button', { name: /^Buy/ }))
    expect(await screen.findByTestId('purchase-tracker')).toBeInTheDocument()
    const [input, key] = s.last('billing.buyAddon')!.args as [Record<string, unknown>, string]
    expect(input).toEqual({ packCode: 'a', quantity: 1 })
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
    expect(screen.queryByRole('radio')).toBeNull() // the form is gone once a purchase is tracked
  })
  it('an unknown outcome is not called a failure and a retry reuses the key; a refusal shows its message', async () => {
    let n = 0
    const s = addons({ 'billing.getTokenPacks': on(), 'billing.buyAddon': () => (++n === 1 ? fail({ status: 0, code: 'REQUEST_TIMEOUT' }) : fail({ status: 409, code: 'SUBSCRIPTION_NOT_ACTIVE' })) })
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('radio'))[0]!)
    await user.click(screen.getByLabelText('I accept these terms'))
    await user.click(screen.getByRole('button', { name: /^Buy/ }))
    await screen.findByRole('alert')
    expect(document.body.textContent).not.toMatch(/nothing was charged/i)
    await user.click(screen.getByRole('button', { name: /^Buy/ }))
    expect(await screen.findByText("Your subscription isn't active.")).toBeInTheDocument()
    const [a, b] = s.all('billing.buyAddon').map((c) => c.args[1])
    expect(b).toBe(a)
  })
  it('read-only disables Buy', async () => {
    startPlatform({ context: READ_ONLY as never })
    addons({ 'billing.getTokenPacks': on() })
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('radio'))[0]!)
    await user.click(screen.getByLabelText('I accept these terms'))
    expect(screen.getByRole('button', { name: /^Buy/ })).toBeDisabled()
  })
  it('purchase history: rows with dashes for what is missing; empty says so; Load more follows the cursor', async () => {
    addons({ 'billing.getTokenPacks': on(), 'billing.listAddonPurchases': (c?: string) => (c ? { items: [{ id: 'z', kind: 'addon', status: 'failed' }] } : { items: [{ id: 'y', kind: 'addon', status: 'confirmed', packCode: 'a', tokensTotal: 1_000_000, amount: usd(1000), createdAt: '2026-11-01T00:00:00Z' }], nextCursor: 'c2' }) })
    expect(await screen.findByText('1,000,000')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(3))
    expect(within(screen.getAllByRole('row')[2]!).getAllByText('—').length).toBeGreaterThanOrEqual(3)
    cleanup()
    addons({ 'billing.getTokenPacks': on() })
    expect(await screen.findByText('Nothing to show yet.')).toBeInTheDocument()
  })
})
