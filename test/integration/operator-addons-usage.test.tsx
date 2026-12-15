// Operator O9 token add-ons and O10 usage (LLD §11.9).
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AddOnsPage } from '../../src/operator/presentation/pages/AddOnsPage'
import { UsagePage } from '../../src/operator/presentation/pages/UsagePage'
import { startPlatform } from '../fixtures/platform'
import { act, fail, fakeOps, label, REASON, renderOp, TID } from '../fixtures/ops'

afterEach(() => { cleanup(); rs.restoreAllMocks() })
beforeEach(() => { startPlatform() })

const packs = [
  { id: 'a1', total_tokens: 1_000_000, remaining_tokens: 400_000, status: 'active', removable: true },
  { id: 'a2', total_tokens: 2_000_000, remaining_tokens: 1_500_000, status: 'active', removable: false },
]
const addons = (over: Record<string, unknown> = {}) => fakeOps({ 'entitlements.listAddons': packs, 'billing.getSubscription': { trial: false, plan: 'pro' }, 'entitlements.tenantShortfalls': { items: [] }, ...over })

describe('Operator add-ons (O9)', () => {
  it('lists packs, drawdowns and shortfalls for this tenant', async () => {
    const f = addons({ 'entitlements.drawdowns': [{ id: 'd1', period_start: '2026-12-01', tokens_consumed: 321 }], 'entitlements.tenantShortfalls': { items: [{ id: 's1', status: 'open', requested: 900, available: 100 }] } })
    renderOp(<AddOnsPage />, f.ops)
    expect(await screen.findByText('1000000')).toBeInTheDocument()
    expect(screen.getByText('2026-12-01 · 321')).toBeInTheDocument()
    expect(screen.getByText('s1 · open · 900 / 100')).toBeInTheDocument()
    for (const p of ['entitlements.listAddons', 'entitlements.drawdowns', 'entitlements.tenantShortfalls']) expect(f.last(p)?.args[0]).toBe(TID)
  })
  it('Remove unused is offered only on packs the server marks removable', async () => {
    renderOp(<AddOnsPage />, addons().ops)
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(within(rows[0]!).getByRole('button', { name: 'Remove unused' })).toBeInTheDocument()
    expect(within(rows[1]!).queryByRole('button', { name: 'Remove unused' })).toBeNull()
  })
  it('Remove sends the tenant, the pack id and the reason; a partly used pack is explained', async () => {
    const f = addons()
    renderOp(<AddOnsPage />, f.ops)
    await screen.findByText('1000000')
    await act('Remove unused', {}, { confirm: 'Remove unused' })
    await waitFor(() => expect(f.all('entitlements.removeAddon')).toHaveLength(1))
    expect(f.last('entitlements.removeAddon')!.args.slice(0, 3)).toEqual([TID, 'a1', REASON])
    cleanup()
    const g = addons({ 'entitlements.removeAddon': fail({ status: 409, code: 'PACK_PARTIALLY_USED' }) })
    renderOp(<AddOnsPage />, g.ops)
    await screen.findByText('1000000')
    await act('Remove unused', {}, { confirm: 'Remove unused' })
    expect(await screen.findByText("Tokens were drawn from this pack; it can't be removed.")).toBeInTheDocument()
  })
  it('Grant tokens sends the token total as a whole number against the monthly token limit', async () => {
    const f = addons()
    renderOp(<AddOnsPage />, f.ops)
    await screen.findByText('1000000')
    await act('Grant tokens', { Tokens: '250000' }, { confirm: 'Grant 250000 tokens' })
    await waitFor(() => expect(f.all('entitlements.grantAddon')).toHaveLength(1))
    expect(f.last('entitlements.grantAddon')!.args.slice(0, 2)).toEqual([TID, { limit_key: 'llm_token_quota_monthly', total_tokens: 250000, reason: REASON }])
  })
  it.each(['0', '-1', '1.5', '9007199254740993'])('Grant tokens refuses %s', async (bad) => {
    const f = addons()
    renderOp(<AddOnsPage />, f.ops)
    await screen.findByText('1000000')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Grant tokens' }))
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(label('Tokens')), bad)
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Enter a whole number of tokens greater than zero.')
    expect(within(dlg).getByRole('button', { name: /^Grant/ })).toBeDisabled()
  })
  it('the trial cap section appears for a trial and for a tenant with no billing account, never for a paying one', async () => {
    renderOp(<AddOnsPage />, addons({ 'billing.getSubscription': { trial: true } }).ops)
    expect(await screen.findByText('Trial add-on cap')).toBeInTheDocument()
    cleanup()
    renderOp(<AddOnsPage />, addons({ 'billing.getSubscription': fail({ status: 404, code: 'SUBSCRIPTION_NOT_FOUND' }) }).ops)
    expect(await screen.findByText('Trial add-on cap')).toBeInTheDocument()
    cleanup()
    renderOp(<AddOnsPage />, addons().ops)
    await screen.findByText('1000000')
    expect(screen.queryByText('Trial add-on cap')).toBeNull()
  })
  it('Change cap sends packs and amount; values outside 1–10 packs or 1–200000 are refused', async () => {
    const f = addons({ 'billing.getSubscription': { trial: true } })
    renderOp(<AddOnsPage />, f.ops)
    await screen.findByText('Trial add-on cap')
    await act('Change cap', { 'Maximum packs (1–10)': '3', 'Maximum amount (minor units, 1–200000)': '12000' }, { confirm: 'Change cap' })
    await waitFor(() => expect(f.all('billing.trialAddonCap')).toHaveLength(1))
    expect(f.last('billing.trialAddonCap')!.args.slice(0, 2)).toEqual([TID, { max_packs: 3, max_amount_minor: 12000, reason: REASON }])
  })
  it.each([['0', '5000'], ['11', '5000'], ['3', '0'], ['3', '200001']])('Change cap refuses %s packs / %s amount', async (packsN, amount) => {
    renderOp(<AddOnsPage />, addons({ 'billing.getSubscription': { trial: true } }).ops)
    await screen.findByText('Trial add-on cap')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Change cap' }))
    const dlg = await screen.findByRole('dialog')
    const p = within(dlg).getByLabelText(/^Maximum packs/); const a = within(dlg).getByLabelText(/^Maximum amount/)
    await user.clear(p); await user.type(p, packsN); await user.clear(a); await user.type(a, amount)
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    expect(within(dlg).getByRole('button', { name: 'Change cap' })).toBeDisabled()
  })
  it('a 404 from the cap route says it is not available in this environment', async () => {
    const f = addons({ 'billing.getSubscription': { trial: true }, 'billing.trialAddonCap': fail({ status: 404, code: 'ROUTE_NOT_FOUND' }) })
    renderOp(<AddOnsPage />, f.ops)
    await screen.findByText('Trial add-on cap')
    await act('Change cap', {}, { confirm: 'Change cap' })
    expect(await screen.findByText('Not available in this environment.')).toBeInTheDocument()
  })
})

const month = (extra: Record<string, unknown> = {}) => ({ periods: [{ start: '2026-12-01', end: '2027-01-01', kind: 'monthly', status: 'open', counters: [{ resource: 'llm_tokens', used: 120, evaluated_limit: 1000 }, { resource: 'api_requests', used: 5, evaluated_limit: null }] }], corrections: [{ correction_id: 'cor-1', resource: 'llm_tokens', delta: -50 }], sync: [{ target: 'gateway', acked_version: 3, desired_version: 4, frozen: true, last_error: 'timeout' }], ...extra })
const thisMonth = new Date().toISOString().slice(0, 7)

describe('Operator usage (O10)', () => {
  it('reads the current month by default and shows periods with "∞" for no limit, corrections and sync state', async () => {
    const f = fakeOps({ 'usage.month': month() })
    renderOp(<UsagePage />, f.ops)
    expect(await screen.findByText(/llm_tokens: 120\/1000/)).toBeInTheDocument()
    expect(screen.getByText(/api_requests: 5\/∞/)).toBeInTheDocument()
    expect(screen.getByText(/gateway: 3\/4 · frozen · timeout/)).toBeInTheDocument()
    expect(f.last('usage.month')?.args).toEqual([TID, thisMonth])
  })
  it('takes the month from the URL, and falls back to this month for one that is not YYYY-MM', async () => {
    const f = fakeOps({ 'usage.month': month() })
    renderOp(<UsagePage />, f.ops, { route: '/usage?month=2026-03' })
    await screen.findByText('Periods')
    expect(f.last('usage.month')?.args).toEqual([TID, '2026-03'])
    cleanup()
    const g = fakeOps({ 'usage.month': month() })
    renderOp(<UsagePage />, g.ops, { route: '/usage?month=2026-13' })
    await screen.findByText('Periods')
    expect(g.last('usage.month')?.args).toEqual([TID, thisMonth])
    cleanup()
    const h = fakeOps({ 'usage.month': month() })
    renderOp(<UsagePage />, h.ops, { route: '/usage?month=<script>' })
    await screen.findByText('Periods')
    expect(h.last('usage.month')?.args).toEqual([TID, thisMonth])
  })
  it('Correction sends month, resource, a whole-number delta and the reason, then re-reads', async () => {
    const f = fakeOps({ 'usage.month': month() })
    renderOp(<UsagePage />, f.ops, { route: '/usage?month=2026-11' })
    await screen.findByText('Periods')
    await act('Correction', { Resource: 'llm_tokens', 'Delta (+/-)': '-250', 'Shortfall reference (optional)': 'SF-12' }, { confirm: 'Apply -250' })
    await waitFor(() => expect(f.all('usage.correction')).toHaveLength(1))
    expect(f.last('usage.correction')!.args.slice(0, 2)).toEqual([TID, { month: '2026-11', resource: 'llm_tokens', delta: -250, reason: REASON, shortfall_ref: 'SF-12' }])
    await waitFor(() => expect(f.all('usage.month').length).toBeGreaterThan(1))
  })
  it.each(['0', '1.5', 'abc'])('Correction refuses a delta of %s', async (bad) => {
    renderOp(<UsagePage />, fakeOps({ 'usage.month': month() }).ops)
    await screen.findByText('Periods')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Correction' }))
    const dlg = await screen.findByRole('dialog')
    await user.selectOptions(within(dlg).getByLabelText('Resource'), 'api_requests')
    await user.type(within(dlg).getByLabelText(label('Delta')), bad)
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    expect(within(dlg).getByRole('button', { name: /^Apply/ })).toBeDisabled()
  })
  it('a correction that would take usage below zero is explained', async () => {
    const f = fakeOps({ 'usage.month': month(), 'usage.correction': fail({ status: 422, code: 'CORRECTION_BELOW_ZERO' }) })
    renderOp(<UsagePage />, f.ops)
    await screen.findByText('Periods')
    await act('Correction', { Resource: 'llm_tokens', 'Delta (+/-)': '-99999' }, { confirm: 'Apply -99999' })
    expect(await screen.findByText('The correction would take usage below zero.')).toBeInTheDocument()
  })
  it('Re-sync limits sends the reason for this tenant', async () => {
    const f = fakeOps({ 'usage.month': month() })
    renderOp(<UsagePage />, f.ops)
    await screen.findByText('Periods')
    await act('Re-sync limits', {}, { confirm: 'Re-sync limits' })
    await waitFor(() => expect(f.all('usage.limitSync')).toHaveLength(1))
    expect(f.last('usage.limitSync')!.args.slice(0, 2)).toEqual([TID, REASON])
  })
  it('Copy puts the correction id on the clipboard', async () => {
    const writeText = rs.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderOp(<UsagePage />, fakeOps({ 'usage.month': month() }).ops)
    await userEvent.click(await screen.findByRole('button', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledWith('cor-1')
  })
  it('a month with no usage period is explained', async () => {
    renderOp(<UsagePage />, fakeOps({ 'usage.month': fail({ status: 404, code: 'PERIOD_NOT_FOUND' }) }).ops)
    expect(await screen.findByTestId('problem-panel')).toHaveTextContent('No usage period for that month.')
  })
})
