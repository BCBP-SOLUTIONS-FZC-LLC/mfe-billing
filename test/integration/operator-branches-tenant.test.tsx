// Branches of the tenant-scoped operator pages that the happy-path tests leave out: sparse server data (a field
// missing), empty lists, the other row variants, and the dialogs reopened from a saved draft.
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { registerNavigator } from '@bcbp-solutions-fzc-llc/frontend-sdk/nav'
import { storage } from '@bcbp-solutions-fzc-llc/frontend-sdk/storage'
import { SubscriptionPage } from '../../src/operator/presentation/pages/SubscriptionPage'
import { InvoicesPage } from '../../src/operator/presentation/pages/InvoicesPage'
import { EntitlementsPage } from '../../src/operator/presentation/pages/EntitlementsPage'
import { AddOnsPage } from '../../src/operator/presentation/pages/AddOnsPage'
import { UsagePage } from '../../src/operator/presentation/pages/UsagePage'
import { OperatorRoutes } from '../../src/operator/app/routes'
import { OperatorProviders } from '../../src/operator/app/providers/OperatorProviders'
import { NsProvider } from '../../src/shared/lib/i18n'
import type { Ops } from '../../src/operator/infrastructure/api/ops'
import { platformNow, startPlatform } from '../fixtures/platform'
import { act, fail, fakeOps, label, REASON, renderOp, TID } from '../fixtures/ops'

afterEach(cleanup)
beforeEach(() => { startPlatform(); sessionStorage.clear() })

/** Saves a draft the way a step-up redirect does, so the dialog mounts with these values and no others. */
const seed = (action: string, values: Record<string, string>) => storage('billing-operator', { area: 'session' }).set(`draft:${action}`, { values, reason: '' })
const submitOf = (dlg: HTMLElement) => dlg.querySelector('button[type=submit]') as HTMLButtonElement
const usd = (n: number) => ({ amount_minor: n, currency: 'USD' })

describe('Subscription: sparse data', () => {
  it('a subscription with nothing but its shape shows a dash for each missing field, "Running", and no controls that need data', async () => {
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': {} }).ops)
    expect(await screen.findByText('— · —')).toBeInTheDocument() // plan and status
    expect(screen.getByText('Running')).toBeInTheDocument()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(5) // origin, provider, seats, renewal, ...
    expect(screen.getByLabelText('no amount')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open in Stripe' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reverse conversion' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Saga action' })).toBeNull()
    expect(screen.queryByText('Conversion saga')).toBeNull()
    expect(screen.getByText('Nothing to show yet.')).toBeInTheDocument() // the empty event ledger
  })
  it('a saga with no id and no state is shown with dashes and offers neither Reverse nor a saga action', async () => {
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': { plan: 'pro', status: 'active', saga: {} } }).ops)
    expect(await screen.findByText('Conversion saga')).toBeInTheDocument()
    expect(screen.getByText(/^— · Next attempt: —$/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Saga action' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reverse conversion' })).toBeNull()
  })
  it('a saga with an id but no state offers the saga action, and one with a state but no id does not', async () => {
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': { plan: 'pro', saga: { saga_id: 's-1' } } }).ops)
    expect(await screen.findByRole('button', { name: 'Saga action' })).toBeInTheDocument()
    cleanup()
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': { plan: 'pro', saga: { state: 'failed' } } }).ops)
    await screen.findByText('Conversion saga')
    expect(screen.queryByRole('button', { name: 'Saga action' })).toBeNull()
  })
  it('Replay needs a failed, received or processing row with a provider event id and a provider', async () => {
    const ledger = [
      { provider_event_id: 'evt-ok', event_type: 'invoice.paid', status: 'failed', outcome: 'boom' },
      { provider_event_id: 'evt-nostatus', event_type: 'x.y' }, // no status at all
      { event_type: 'no.id', status: 'failed' }, // failed but no event id to replay
      { provider_event_id: 'evt-done', event_type: 'a.b', status: 'processed' },
    ]
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': { plan: 'pro', provider: 'stripe', ledger } }).ops)
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(rows).toHaveLength(4)
    expect(within(rows[0]!).getByRole('button', { name: 'Replay' })).toBeInTheDocument()
    for (const r of rows.slice(1)) expect(within(r).queryByRole('button', { name: 'Replay' })).toBeNull()
    cleanup()
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': { plan: 'pro', ledger: [ledger[0]] } }).ops) // no provider
    const only = (await screen.findAllByRole('row'))[1]!
    expect(within(only).queryByRole('button', { name: 'Replay' })).toBeNull()
  })
  it('lists purchases from either list alone, with the amount', async () => {
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': { plan: 'pro', seat_purchases: [{ purchase_id: 'p1', kind: 'seats', status: 'paid', amount: usd(1500) }] } }).ops)
    expect(await screen.findByText(/seats · paid ·/)).toHaveTextContent('$15.00')
    cleanup()
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': { plan: 'pro', quota_addon_purchases: [{ purchase_id: 'q1', kind: 'tokens', status: 'pending' }] } }).ops)
    expect(await screen.findByText(/tokens · pending ·/)).toBeInTheDocument()
    expect(screen.getAllByLabelText('no amount')).toHaveLength(2) // the unit price and the purchase both have no amount
  })
  it('a Saga action dialog restored with no action cannot be confirmed and has a blank confirm label', async () => {
    seed('saga.retry', {})
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': { plan: 'pro', saga: { saga_id: 's-1', state: 'failed' } } }).ops)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Saga action' }))
    const dlg = await screen.findByRole('dialog')
    expect(submitOf(dlg)).toBeDisabled()
    expect(submitOf(dlg).textContent?.trim()).toBe('')
  })
  it('the Convert dialog restored from a draft with no values cannot be confirmed, and says seats are wrong', async () => {
    seed('conversion.stub', {})
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': fail({ status: 404, code: 'SUBSCRIPTION_NOT_FOUND' }) }).ops)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Convert (invoiced offline)' }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Seats must be a whole number of at least 1.')
    expect(submitOf(dlg)).toBeDisabled()
    expect(submitOf(dlg)).toHaveTextContent('Convert to with seats')
  })
})

describe('Invoices: sparse data and every row variant', () => {
  it('a response with no item list says there is nothing to show', async () => {
    renderOp(<InvoicesPage />, fakeOps({ 'billing.listInvoices': {} }).ops)
    expect(await screen.findByText('Nothing to show yet.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })
  it('a row is named by its number, else by its invoice id, and an open one has no actions', async () => {
    renderOp(<InvoicesPage />, fakeOps({ 'billing.listInvoices': { items: [{ invoice_id: 'inv-77', status: 'open', amount_due: usd(500), amount_paid: usd(0) }, { invoice_id: 'inv-78', number: 'INV-0078', status: 'void' }] } }).ops)
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(within(rows[0]!).getByText('inv-77')).toBeInTheDocument()
    expect(within(rows[1]!).getByText('INV-0078')).toBeInTheDocument()
    expect(within(rows[1]!).getAllByLabelText('no amount')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Refund' })).toBeNull()
    expect(screen.queryByText('Held for review')).toBeNull()
  })
  it('a paid invoice with no id and no currency still refunds in USD, sending an empty invoice id and the typed category', async () => {
    const f = fakeOps({ 'billing.listInvoices': { items: [{ status: 'paid', kind: 'token_addon' }] } })
    renderOp(<InvoicesPage />, f.ops)
    await act('Refund', { Category: 'fraud', 'Amount (USD)': '12.50' }, { confirm: 'Refund $12.50' })
    await waitFor(() => expect(f.all('billing.refund')).toHaveLength(1))
    expect(f.last('billing.refund')!.args.slice(0, 2)).toEqual([TID, { invoice_id: '', amount: usd(1250), category: 'fraud', reason: REASON }])
  })
  it('a draft with no id is disposed with an empty invoice id', async () => {
    const f = fakeOps({ 'billing.listInvoices': { items: [{ status: 'draft' }] } })
    renderOp(<InvoicesPage />, f.ops)
    expect(await screen.findByText('Held for review')).toBeInTheDocument()
    await act('Held draft', { Action: 'void' }, { confirm: 'void' })
    await waitFor(() => expect(f.all('billing.disposition')).toHaveLength(1))
    expect(f.last('billing.disposition')!.args.slice(0, 3)).toEqual([TID, '', { action: 'void', reason: REASON }])
  })
  it('a Held draft dialog restored with no action cannot be confirmed and has a blank confirm label', async () => {
    seed('invoice.disposition', {})
    renderOp(<InvoicesPage />, fakeOps({ 'billing.listInvoices': { items: [{ invoice_id: 'd1', status: 'draft' }] } }).ops)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Held draft' }))
    const dlg = await screen.findByRole('dialog')
    expect(submitOf(dlg)).toBeDisabled()
    expect(submitOf(dlg).textContent?.trim()).toBe('')
  })
  it('the currency comes from the first invoice, so a EUR account adjusts in euros', async () => {
    const f = fakeOps({ 'billing.listInvoices': { items: [{ invoice_id: 'e1', status: 'open', amount_due: { amount_minor: 100, currency: 'EUR' } }] } })
    renderOp(<InvoicesPage />, f.ops)
    await screen.findByText('e1')
    await act('Adjustment', { Kind: 'debit', 'Amount (EUR)': '3.00', Description: 'late fee' }, { confirm: /^debit/ })
    await waitFor(() => expect(f.all('billing.adjustment')).toHaveLength(1))
    expect(f.last('billing.adjustment')!.args[1]).toEqual({ kind: 'debit', amount: { amount_minor: 300, currency: 'EUR' }, description: 'late fee', reason: REASON })
  })
  it('an Adjustment dialog restored from a draft without its fields shows the amount error and a blank confirm label', async () => {
    seed('invoice.adjustment', { description: 'x' })
    renderOp(<InvoicesPage />, fakeOps({ 'billing.listInvoices': { items: [] } }).ops)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Adjustment' }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Enter an amount greater than zero')
    expect(submitOf(dlg)).toBeDisabled()
    expect(submitOf(dlg).textContent?.trim()).toBe('')
  })
  it('a Refund dialog restored from a draft without an amount shows the amount error', async () => {
    seed('invoice.refund', { category: 'fraud' })
    renderOp(<InvoicesPage />, fakeOps({ 'billing.listInvoices': { items: [{ invoice_id: 'r1', status: 'paid' }] } }).ops)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Refund' }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Enter an amount greater than zero')
    expect(submitOf(dlg)).toBeDisabled()
  })
})

const effective = (extra: Record<string, unknown> = {}) => ({ plan_code: 'pro', state: 'active', model_tier: 'standard', limits: {}, ...extra })

describe('Entitlements: sparse data and the other branches', () => {
  it('an effective set with no limits, no flags and no version shows Unlimited and a dash', async () => {
    renderOp(<EntitlementsPage />, fakeOps({ 'entitlements.get': {} }).ops)
    await screen.findByText('Feature flags')
    expect(screen.getAllByText('Unlimited').length).toBeGreaterThanOrEqual(5)
    expect(screen.getByText('Feature flags').nextElementSibling).toHaveTextContent('—')
  })
  it('a null override list shows a dash for every key and no Remove', async () => {
    renderOp(<EntitlementsPage />, fakeOps({ 'entitlements.get': effective(), 'entitlements.listOverrides': null }).ops)
    const row = (await screen.findByText('tender_limit', { selector: 'td' })).closest('tr')!
    expect(within(row).getByText('—')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
  })
  it('an override with no value is unlimited', async () => {
    renderOp(<EntitlementsPage />, fakeOps({ 'entitlements.get': effective(), 'entitlements.listOverrides': [{ limit_key: 'tender_limit' }] }).ops)
    const row = (await screen.findByText('tender_limit', { selector: 'td' })).closest('tr')!
    expect(within(row).getByText('Unlimited')).toBeInTheDocument()
  })
  it('Set with an expiry sends it as an ISO time; Set without one sends none', async () => {
    const f = fakeOps({ 'entitlements.get': () => new Promise(() => undefined) }) // never answers, so nothing re-reads
    renderOp(<EntitlementsPage />, f.ops)
    const row = (await screen.findByText('tender_limit', { selector: 'td' })).closest('tr')!
    const user = userEvent.setup()
    await user.click(within(row).getByRole('button', { name: 'Set' }))
    let dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(label('Value')), '12')
    await user.type(within(dlg).getByLabelText(label('Expires')), '2027-03-01T10:00')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Set' }))
    await waitFor(() => expect(f.all('entitlements.setOverride')).toHaveLength(1))
    expect(f.last('entitlements.setOverride')!.args.slice(0, 3)).toEqual([TID, 'tender_limit', { value: 12, reason: REASON, expires_at: new Date('2027-03-01T10:00').toISOString() }])
    cleanup()
    renderOp(<EntitlementsPage />, f.ops)
    const row2 = (await screen.findByText('tender_limit', { selector: 'td' })).closest('tr')!
    await user.click(within(row2).getByRole('button', { name: 'Set' }))
    dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(label('Value')), '13')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Set' }))
    await waitFor(() => expect(f.all('entitlements.setOverride')).toHaveLength(2))
    expect(f.last('entitlements.setOverride')!.args[2]).toEqual({ value: 13, reason: REASON })
  })
  it('Remove sends the tenant, key and reason, and then reads the effective set again', async () => {
    const f = fakeOps({ 'entitlements.get': effective({ version: 1 }), 'entitlements.listOverrides': [{ limit_key: 'tender_limit', value: 5 }] })
    renderOp(<EntitlementsPage />, f.ops)
    const row = (await screen.findByText('tender_limit', { selector: 'td' })).closest('tr')!
    const user = userEvent.setup()
    await user.click(within(row).getByRole('button', { name: 'Remove' }))
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(f.all('entitlements.removeOverride')).toHaveLength(1))
    expect(f.last('entitlements.removeOverride')!.args.slice(0, 3)).toEqual([TID, 'tender_limit', REASON])
    await waitFor(() => expect(f.all('entitlements.listOverrides').length).toBeGreaterThan(1), { timeout: 5000 }) // the write-reflected poll refreshed the page
  }, 15_000)
  it('after a write the poll keeps reading while the server sends no version at all', async () => {
    const f = fakeOps({ 'entitlements.get': {} })
    renderOp(<EntitlementsPage />, f.ops)
    const row = (await screen.findByText('tender_limit', { selector: 'td' })).closest('tr')!
    await screen.findAllByText('Unlimited')
    const user = userEvent.setup()
    await user.click(within(row).getByRole('button', { name: 'Set' }))
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(label('Value')), '9')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Set' }))
    await waitFor(() => expect(f.all('entitlements.setOverride')).toHaveLength(1))
    const before = f.all('entitlements.get').length
    await waitFor(() => expect(f.all('entitlements.get').length).toBeGreaterThan(before), { timeout: 6000 })
    const afterFirst = f.all('entitlements.get').length
    await waitFor(() => expect(f.all('entitlements.get').length).toBeGreaterThan(afterFirst), { timeout: 6000 }) // version 0 never exceeds 0, so it reads again
  }, 30_000)
  it('Assign profile sends the plan, profile and ISO times, then reads the effective set again', async () => {
    const f = fakeOps({ 'entitlements.get': effective({ version: 2 }) })
    renderOp(<EntitlementsPage />, f.ops)
    await screen.findByText('Trial profile')
    const end = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 16)
    await act('Assign profile', { Plan: 'pro', Profile: 'reduced_plan', Starts: '2026-12-01T00:00', Ends: end }, { confirm: 'Assign profile' })
    await waitFor(() => expect(f.all('entitlements.assignTrialProfile')).toHaveLength(1))
    expect(f.last('entitlements.assignTrialProfile')!.args.slice(0, 2)).toEqual([TID, { plan_code: 'pro', profile: 'reduced_plan', starts_at: new Date('2026-12-01T00:00').toISOString(), ends_at: new Date(end).toISOString(), reason: REASON }])
  })
  it('an Assign profile dialog restored with no end refuses it as not in the future', async () => {
    seed('ent.trial.assign', { plan: 'pro' })
    renderOp(<EntitlementsPage />, fakeOps({ 'entitlements.get': effective() }).ops)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Assign profile' }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('alert')).toHaveTextContent('The end must be in the future.')
  })
  it('a trial profile with no fields shows dashes; trial overrides are listed, or "nothing to show" when empty or null', async () => {
    renderOp(<EntitlementsPage />, fakeOps({ 'entitlements.get': effective(), 'entitlements.getTrialProfile': {}, 'entitlements.listTrialOverrides': [{ limit_key: 'tender_limit', value: 3 }, { limit_key: 'workflow_template_limit', value: 8 }] }).ops)
    expect(await screen.findByText('tender_limit: 3')).toBeInTheDocument()
    expect(screen.getByText('workflow_template_limit: 8')).toBeInTheDocument()
    expect(screen.getByText(/^— · →$/)).toBeInTheDocument()
    cleanup()
    renderOp(<EntitlementsPage />, fakeOps({ 'entitlements.get': effective(), 'entitlements.getTrialProfile': { profile: 'full_plan', starts_at: 'S', ends_at: 'E' }, 'entitlements.listTrialOverrides': null }).ops)
    expect(await screen.findByText('full_plan · S → E')).toBeInTheDocument()
    expect(await screen.findByText('Nothing to show yet.')).toBeInTheDocument()
  })
})

describe('Token add-ons: sparse data and the other branches', () => {
  const quiet = (over: Record<string, unknown> = {}) => fakeOps({ 'billing.getSubscription': { trial: false }, 'entitlements.tenantShortfalls': {}, ...over })
  it('null lists and a shortfall page with no items say there is nothing to show in each section', async () => {
    renderOp(<AddOnsPage />, quiet({ 'entitlements.listAddons': null, 'entitlements.drawdowns': null }).ops)
    await waitFor(() => expect(screen.getAllByText('Nothing to show yet.')).toHaveLength(3))
    expect(screen.queryByRole('table')).toBeNull()
  })
  it('a pack with no id, status or expiry shows a dash for the expiry, and its Remove sends an empty pack id', async () => {
    const f = quiet({ 'entitlements.listAddons': [{ total_tokens: 100, remaining_tokens: 40, removable: true }] })
    renderOp(<AddOnsPage />, f.ops)
    const row = (await screen.findAllByRole('row'))[1]!
    expect(within(row).getByText('—')).toBeInTheDocument()
    await act('Remove unused', {}, { confirm: 'Remove unused' })
    await waitFor(() => expect(f.all('entitlements.removeAddon')).toHaveLength(1))
    expect(f.last('entitlements.removeAddon')!.args.slice(0, 3)).toEqual([TID, '', REASON])
  })
  it('lists drawdowns and shortfalls, with an empty status for a shortfall that has none', async () => {
    renderOp(<AddOnsPage />, quiet({ 'entitlements.drawdowns': [{ id: 'd1', period_start: '2026-11-01', tokens_consumed: 750 }], 'entitlements.tenantShortfalls': { items: [{ id: 'sf-1', requested: 900, available: 100 }, { id: 'sf-2', status: 'open', requested: 5, available: 1 }] } }).ops)
    expect(await screen.findByText('2026-11-01 · 750')).toBeInTheDocument()
    expect(screen.getByText('sf-1 · · 900 / 100')).toBeInTheDocument()
    expect(screen.getByText('sf-2 · open · 5 / 1')).toBeInTheDocument()
  })
  it('Grant tokens with an expiry sends it as an ISO time', async () => {
    const f = quiet()
    renderOp(<AddOnsPage />, f.ops)
    await act('Grant tokens', { Tokens: '5000', Expires: '2027-02-01T08:00' }, { confirm: 'Grant 5000 tokens' })
    await waitFor(() => expect(f.all('entitlements.grantAddon')).toHaveLength(1))
    expect(f.last('entitlements.grantAddon')!.args.slice(0, 2)).toEqual([TID, { limit_key: 'llm_token_quota_monthly', total_tokens: 5000, reason: REASON, expires_at: new Date('2027-02-01T08:00').toISOString() }])
  })
  it('a Grant dialog restored with no tokens refuses it with a blank count in the label', async () => {
    seed('addon.grant', {})
    renderOp(<AddOnsPage />, quiet().ops)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Grant tokens' }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Enter a whole number of tokens greater than zero.')
    expect(submitOf(dlg)).toHaveTextContent('Grant tokens')
    expect(submitOf(dlg)).toBeDisabled()
  })
  it('the trial cap shows for a trial subscription and is hidden when the subscription read fails some other way', async () => {
    renderOp(<AddOnsPage />, quiet({ 'billing.getSubscription': { trial: true } }).ops)
    expect(await screen.findByRole('button', { name: 'Change cap' })).toBeInTheDocument()
    cleanup()
    renderOp(<AddOnsPage />, quiet({ 'billing.getSubscription': fail({ status: 500, code: 'BOOM' }) }).ops)
    await screen.findByText('Add-on packs')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Change cap' })).toBeNull())
  })
})

describe('Usage: sparse data and the other branches', () => {
  it('a month answer with nothing in it shows empty sections, not an error', async () => {
    renderOp(<UsagePage />, fakeOps({ 'usage.month': {} }).ops)
    expect(await screen.findByText('Periods')).toBeInTheDocument()
    expect(screen.getByText('Nothing to show yet.')).toBeInTheDocument() // corrections
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('shows a counter with no limit as ∞, a frozen sync with its error, and an unfrozen one with neither', async () => {
    renderOp(<UsagePage />, fakeOps({ 'usage.month': {
      periods: [{ start: '2026-12-01', end: '2026-12-31', kind: 'billing', status: 'open', counters: [{ resource: 'llm_tokens', used: 5 }, { resource: 'api_requests', used: 7, evaluated_limit: 100 }] }, { start: '2026-11-01', end: '2026-11-30', kind: 'billing', status: 'closed' }],
      corrections: [{ resource: 'llm_tokens', delta: -5 }],
      sync: [{ target: 'gateway', acked_version: 1, desired_version: 2, frozen: true, last_error: 'timeout' }, { target: 'edge', acked_version: 2, desired_version: 2 }],
    } }).ops)
    expect(await screen.findByText('llm_tokens: 5/∞')).toBeInTheDocument()
    expect(screen.getByText('api_requests: 7/100')).toBeInTheDocument()
    expect(screen.getByText('gateway: 1/2 · frozen · timeout')).toBeInTheDocument()
    expect(screen.getByText('edge: 2/2')).toBeInTheDocument()
    expect(screen.getByText(/llm_tokens -5/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Copy' })) // a correction with no id copies an empty string without failing
  })
  it('changing the month input reads that month, and clearing it keeps the current one', async () => {
    const f = fakeOps({ 'usage.month': { periods: [], corrections: [], sync: [] } })
    renderOp(<UsagePage />, f.ops, { route: '/usage?month=2026-09' })
    const input = await screen.findByLabelText('Month')
    expect(input).toHaveValue('2026-09')
    fireEvent.change(input, { target: { value: '2026-10' } })
    await waitFor(() => expect(f.last('usage.month')?.args).toEqual([TID, '2026-10']))
    expect(input).toHaveValue('2026-10')
    const reads = f.all('usage.month').length
    fireEvent.change(input, { target: { value: '' } })
    await new Promise((r) => setTimeout(r, 40))
    expect(input).toHaveValue('2026-10')
    expect(f.all('usage.month')).toHaveLength(reads)
  })
  it('Correction with a shortfall reference sends it; without one it sends none', async () => {
    const f = fakeOps({ 'usage.month': {} })
    renderOp(<UsagePage />, f.ops, { route: '/usage?month=2026-09' })
    await screen.findByText('Periods')
    await act('Correction', { Resource: 'api_requests', 'Delta (+/-)': '-4', 'Shortfall reference': 'sf-9' }, { confirm: 'Apply -4' })
    await waitFor(() => expect(f.all('usage.correction')).toHaveLength(1))
    expect(f.last('usage.correction')!.args.slice(0, 2)).toEqual([TID, { month: '2026-09', resource: 'api_requests', delta: -4, reason: REASON, shortfall_ref: 'sf-9' }])
    cleanup()
    const g = fakeOps({ 'usage.month': {} })
    renderOp(<UsagePage />, g.ops, { route: '/usage?month=2026-09' })
    await screen.findByText('Periods')
    await act('Correction', { Resource: 'llm_tokens', 'Delta (+/-)': '9' }, { confirm: 'Apply 9' })
    await waitFor(() => expect(g.all('usage.correction')).toHaveLength(1))
    expect(g.last('usage.correction')!.args[1]).toEqual({ month: '2026-09', resource: 'llm_tokens', delta: 9, reason: REASON })
  })
  it('a Correction dialog restored with no delta refuses it with a blank delta in the label', async () => {
    seed('usage.correction', {})
    renderOp(<UsagePage />, fakeOps({ 'usage.month': {} }).ops)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Correction' }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Enter a whole number other than zero.')
    expect(submitOf(dlg)).toHaveTextContent('Apply')
    expect(submitOf(dlg)).toBeDisabled()
  })
  it('Re-sync limits sends the tenant and reason and then reads the month again', async () => {
    const f = fakeOps({ 'usage.month': {} })
    renderOp(<UsagePage />, f.ops)
    await screen.findByText('Periods')
    const reads = f.all('usage.month').length
    await act('Re-sync limits', {}, { confirm: 'Re-sync limits' })
    await waitFor(() => expect(f.all('usage.limitSync')).toHaveLength(1))
    expect(f.last('usage.limitSync')!.args.slice(0, 2)).toEqual([TID, REASON])
    await waitFor(() => expect(f.all('usage.month').length).toBeGreaterThan(reads))
  })
})

describe('Tenant shell: the IAM hand-offs', () => {
  const OPERATOR = { workspace: { realm: 'operators', trial: false, operator: true } as never, config: { auth: { operatorRealm: 'operators' } } as never, permissions: ['read:platform', 'manage:platform'] as const }
  const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname}</output> }
  function mount(ops: Ops) {
    const { Wrapper } = platformNow()
    return render(
      <MemoryRouter initialEntries={[`/tenants/${TID}/usage?slug=acme`]}>
        <Wrapper><NsProvider ns="billing-operator"><OperatorProviders ops={ops}><OperatorRoutes /><Where /></OperatorProviders></NsProvider></Wrapper>
      </MemoryRouter>,
    )
  }
  it('Feature flags and Owner hand the operator to the IAM remote for this tenant', async () => {
    startPlatform(OPERATOR)
    const went: { app: string; path: string }[] = []
    registerNavigator((app, path) => { went.push({ app, path }) })
    mount(fakeOps({ 'directory.find': { id: TID, name: 'Acme', slug: 'acme' }, 'usage.month': {} }).ops)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Feature flags (IAM)' }))
    await user.click(screen.getByRole('button', { name: 'Owner (IAM)' }))
    expect(went).toEqual([{ app: 'operator', path: `/operator/tenants/${TID}/flags` }, { app: 'operator', path: `/operator/tenants/${TID}/owner` }])
  })
})
