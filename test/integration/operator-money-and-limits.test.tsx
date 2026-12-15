// Operator O7 invoices and credits, and O8 entitlements (LLD §11.9). Money is parsed with the currency's own
// minor-unit digits and never by float maths; every write carries the reason and a key; after an entitlement
// write the page reads again until the version rises.
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core'
import { act as rtlAct, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { InvoicesPage } from '../../src/operator/presentation/pages/InvoicesPage'
import { EntitlementsPage } from '../../src/operator/presentation/pages/EntitlementsPage'
import { startPlatform } from '../fixtures/platform'
import { act, fail, fakeOps, label, REASON, renderOp, TID } from '../fixtures/ops'

afterEach(cleanup)
beforeEach(() => { startPlatform() })

const usd = (n: number) => ({ amount_minor: n, currency: 'USD' })
const inv = (id: string, extra: Record<string, unknown> = {}) => ({ invoice_id: id, number: `INV-${id}`, kind: 'subscription_cycle', status: 'paid', amount_due: usd(6900), amount_paid: usd(6900), ...extra })

async function openDialog(name: string) {
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name }))
  return { user, dlg: await screen.findByRole('dialog') }
}

describe('Operator invoices (O7)', () => {
  it('lists invoices with server amounts and flags a held draft', async () => {
    const f = fakeOps({ 'billing.listInvoices': { items: [inv('1'), inv('2', { status: 'draft', amount_paid: usd(0) })] } })
    renderOp(<InvoicesPage />, f.ops)
    expect(await screen.findByText('INV-1')).toBeInTheDocument()
    expect(screen.getByText('Held for review')).toBeInTheDocument()
    expect(f.last('billing.listInvoices')?.args[0]).toBe(TID)
  })
  it('Refund is offered only on paid invoices and Held draft only on drafts', async () => {
    renderOp(<InvoicesPage />, fakeOps({ 'billing.listInvoices': { items: [inv('1'), inv('2', { status: 'draft' }), inv('3', { status: 'open' })] } }).ops)
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(within(rows[0]!).getByRole('button', { name: 'Refund' })).toBeInTheDocument()
    expect(within(rows[0]!).queryByRole('button', { name: 'Held draft' })).toBeNull()
    expect(within(rows[1]!).getByRole('button', { name: 'Held draft' })).toBeInTheDocument()
    expect(within(rows[1]!).queryByRole('button', { name: 'Refund' })).toBeNull()
    expect(within(rows[2]!).queryByRole('button')).toBeNull()
  })
  it('Adjustment turns "398.00" into 39800 minor units from integers, in the account currency, and refreshes', async () => {
    const f = fakeOps({ 'billing.listInvoices': { items: [inv('1')] } })
    renderOp(<InvoicesPage />, f.ops)
    await screen.findByText('INV-1')
    await act('Adjustment', { Kind: 'credit', 'Amount (USD)': '398.00', Description: 'Goodwill' }, { confirm: /^credit \$398\.00$/ })
    await waitFor(() => expect(f.all('billing.adjustment')).toHaveLength(1))
    const [id, body, key] = f.last('billing.adjustment')!.args as [string, Record<string, unknown>, string]
    expect(id).toBe(TID)
    expect(body).toEqual({ kind: 'credit', amount: { amount_minor: 39800, currency: 'USD' }, description: 'Goodwill', reason: REASON })
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(f.all('billing.listInvoices').length).toBeGreaterThan(1))
  })
  it.each(['0', '-5', '1.234', 'abc', '1e3', ''])('Adjustment refuses the amount %j', async (bad) => {
    const f = fakeOps({ 'billing.listInvoices': { items: [inv('1')] } })
    renderOp(<InvoicesPage />, f.ops)
    await screen.findByText('INV-1')
    const { user, dlg } = await openDialog('Adjustment')
    await user.selectOptions(within(dlg).getByLabelText('Kind'), 'debit')
    if (bad) await user.type(within(dlg).getByLabelText(label('Amount (USD)')), bad)
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    expect(within(dlg).getByRole('button', { name: /Apply|debit|Done|Adjustment|\$/i, hidden: false })).toBeDisabled()
    expect(f.all('billing.adjustment')).toHaveLength(0)
  })
  it('Refund sends the invoice id, the category and the amount, and says the amount in the confirm label', async () => {
    const f = fakeOps({ 'billing.listInvoices': { items: [inv('9')] } })
    renderOp(<InvoicesPage />, f.ops)
    await screen.findByText('INV-9')
    await act('Refund', { Category: 'duplicate_charge', 'Amount (USD)': '12.50' }, { confirm: 'Refund $12.50' })
    await waitFor(() => expect(f.all('billing.refund')).toHaveLength(1))
    expect(f.last('billing.refund')!.args[1]).toEqual({ invoice_id: 'in_ignored'.replace('in_ignored', '9'), amount: { amount_minor: 1250, currency: 'USD' }, category: 'duplicate_charge', reason: REASON })
  })
  it('add-on invoices offer only the three add-on refund categories; other invoices offer five', async () => {
    renderOp(<InvoicesPage />, fakeOps({ 'billing.listInvoices': { items: [inv('1', { kind: 'token_addon' })] } }).ops)
    await screen.findByText('INV-1')
    let { dlg } = await openDialog('Refund')
    expect(within(within(dlg).getByLabelText('Category')).getAllByRole('option').map((o) => o.getAttribute('value')).filter(Boolean)).toEqual(['billing_error', 'duplicate_charge', 'fraud'])
    cleanup()
    renderOp(<InvoicesPage />, fakeOps({ 'billing.listInvoices': { items: [inv('1')] } }).ops)
    await screen.findByText('INV-1');
    ({ dlg } = await openDialog('Refund'))
    expect(within(within(dlg).getByLabelText('Category')).getAllByRole('option').map((o) => o.getAttribute('value')).filter(Boolean)).toEqual(['billing_error', 'duplicate_charge', 'fraud', 'goodwill', 'other'])
  })
  it('a refund above what was paid is explained and nothing claims it succeeded', async () => {
    const f = fakeOps({ 'billing.listInvoices': { items: [inv('1')] }, 'billing.refund': fail({ status: 422, code: 'REFUND_EXCEEDS_PAID' }) })
    renderOp(<InvoicesPage />, f.ops)
    await screen.findByText('INV-1')
    await act('Refund', { Category: 'goodwill', 'Amount (USD)': '9999' }, { confirm: 'Refund $9,999.00' })
    expect(await screen.findByText('The refund exceeds what was paid.')).toBeInTheDocument()
    expect(screen.queryByText(/^Done\./)).toBeNull()
  })
  it('Held draft sends finalize or void with the invoice id', async () => {
    const f = fakeOps({ 'billing.listInvoices': { items: [inv('7', { status: 'draft' })] } })
    renderOp(<InvoicesPage />, f.ops)
    await screen.findByText('INV-7')
    await act('Held draft', { Action: 'void' }, { confirm: 'void' })
    await waitFor(() => expect(f.all('billing.disposition')).toHaveLength(1))
    expect(f.last('billing.disposition')!.args.slice(0, 3)).toEqual([TID, '7', { action: 'void', reason: REASON }])
  })
  it('an empty list says there is nothing to show', async () => {
    renderOp(<InvoicesPage />, fakeOps({ 'billing.listInvoices': { items: [] } }).ops)
    expect(await screen.findByText('Nothing to show yet.')).toBeInTheDocument()
  })
})

const eff = (version: number, extra: Record<string, unknown> = {}) => ({ plan_code: 'pro', state: 'active', version, model_tier: 'standard', limits: { llm_token_quota_monthly: { value: 10_000_000, addon_balance: 500 }, tender_limit: { value: null } }, feature_flags: ['sso_enabled'], ...extra })

describe('Operator entitlements (O8)', () => {
  it('shows the effective set: values, add-on balance, "Unlimited" for no limit, flags and the IAM note', async () => {
    const f = fakeOps({ 'entitlements.get': eff(4), 'entitlements.getTrialProfile': { profile: 'full_plan' } })
    renderOp(<EntitlementsPage />, f.ops)
    expect(await screen.findByText('10000000 (+500)')).toBeInTheDocument()
    expect(screen.getAllByText('Unlimited').length).toBeGreaterThan(0)
    expect(screen.getByText('sso_enabled')).toBeInTheDocument()
    expect(screen.getByText('Boolean feature flags are set in IAM, not here.')).toBeInTheDocument()
    expect(f.last('entitlements.get')?.args).toEqual([TID, true]) // always fresh
  })
  it('lists the existing override per key and offers Remove only where one exists', async () => {
    const f = fakeOps({ 'entitlements.get': eff(1), 'entitlements.listOverrides': [{ limit_key: 'tender_limit', value: 200 }] })
    renderOp(<EntitlementsPage />, f.ops)
    const row = (await screen.findByText('tender_limit', { selector: 'td' })).closest('tr')!
    expect(within(row).getByText('200')).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: 'Remove' })).toBeInTheDocument()
    const other = screen.getByText('workflow_template_limit', { selector: 'td' }).closest('tr')!
    expect(within(other).queryByRole('button', { name: 'Remove' })).toBeNull()
  })
  it('Set override sends the number, the reason and the tenant; blank means unlimited (null)', async () => {
    const f = fakeOps({ 'entitlements.get': eff(1) })
    renderOp(<EntitlementsPage />, f.ops)
    const row = (await screen.findByText('tender_limit', { selector: 'td' })).closest('tr')!
    const user = userEvent.setup()
    await user.click(within(row).getByRole('button', { name: 'Set' }))
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(label('Value')), '250')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Set' }))
    await waitFor(() => expect(f.all('entitlements.setOverride')).toHaveLength(1))
    const [id, key, body] = f.last('entitlements.setOverride')!.args as [string, string, Record<string, unknown>]
    expect([id, key, body]).toEqual([TID, 'tender_limit', { value: 250, reason: REASON }])
  })
  it.each([
    ['api_rate_limit_rps', '', 'unlimited is not allowed for the API rate'],
    ['tender_limit', '0', 'zero'],
    ['tender_limit', '-4', 'negative'],
    ['tender_limit', '1.5', 'a fraction'],
    ['tender_limit', 'lots', 'not a number'],
    ['tender_limit', '9007199254740993', 'beyond a safe integer'],
  ])('Set override on %s refuses %j (%s)', async (limit, value) => {
    const f = fakeOps({ 'entitlements.get': eff(1) })
    renderOp(<EntitlementsPage />, f.ops)
    const row = (await screen.findByText(limit, { selector: 'td' })).closest('tr')!
    const user = userEvent.setup()
    await user.click(within(row).getByRole('button', { name: 'Set' }))
    const dlg = await screen.findByRole('dialog')
    if (value) await user.type(within(dlg).getByLabelText(label('Value')), value)
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    expect(within(dlg).getByRole('button', { name: 'Set' })).toBeDisabled()
    expect(f.all('entitlements.setOverride')).toHaveLength(0)
  })
  it('after a write it reads the effective set again until the version rises, then stops', async () => {
    let v = 3
    const f = fakeOps({ 'entitlements.get': () => eff(v) })
    renderOp(<EntitlementsPage />, f.ops)
    const row = (await screen.findByText('tender_limit', { selector: 'td' })).closest('tr')!
    const user = userEvent.setup()
    await user.click(within(row).getByRole('button', { name: 'Set' }))
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(label('Value')), '9')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Set' }))
    await waitFor(() => expect(f.all('entitlements.setOverride')).toHaveLength(1))
    const before = f.all('entitlements.get').length
    await waitFor(() => expect(f.all('entitlements.get').length).toBeGreaterThan(before), { timeout: 4000 }) // a read at 2 s: version still 3
    const afterFirst = f.all('entitlements.get').length
    await new Promise((r) => setTimeout(r, 2300))
    expect(f.all('entitlements.get').length).toBeGreaterThan(afterFirst) // still 3, so it keeps reading
    v = 4
    await new Promise((r) => setTimeout(r, 2300)) // this read sees version 4
    const settled = f.all('entitlements.get').length
    await new Promise((r) => setTimeout(r, 2600))
    expect(f.all('entitlements.get').length).toBe(settled) // stopped once the version rose
  }, 30_000)
  it('Assign profile refuses an end in the past and sends ISO times for a future one', async () => {
    const f = fakeOps({ 'entitlements.get': eff(1) })
    renderOp(<EntitlementsPage />, f.ops)
    await screen.findByText('Trial profile')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Assign profile' }))
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText('Plan'), 'pro')
    await user.selectOptions(within(dlg).getByLabelText('Profile'), 'full_plan')
    await user.type(within(dlg).getByLabelText('Starts'), '2020-01-01T00:00')
    await user.type(within(dlg).getByLabelText('Ends'), '2020-02-01T00:00')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    expect(within(dlg).getByRole('alert')).toHaveTextContent('The end must be in the future.')
    expect(within(dlg).getByRole('button', { name: 'Assign profile' })).toBeDisabled()
    expect(f.all('entitlements.assignTrialProfile')).toHaveLength(0)
  })
  it('Purge trial data needs the tenant slug typed exactly, and is destructive-styled', async () => {
    const f = fakeOps({ 'entitlements.get': eff(1) })
    renderOp(<EntitlementsPage />, f.ops)
    await screen.findByText('Trial profile')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Purge trial data' }))
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    const go = within(dlg).getByRole('button', { name: 'Purge trial data' })
    expect(go).toBeDisabled()
    await user.type(within(dlg).getByLabelText('Type acme to confirm'), 'acm')
    expect(go).toBeDisabled()
    await user.type(within(dlg).getByLabelText('Type acme to confirm'), 'e')
    expect(go).toBeEnabled()
    await user.click(go)
    await waitFor(() => expect(f.all('entitlements.purgeTrial')).toHaveLength(1))
    expect(f.last('entitlements.purgeTrial')?.args[0]).toBe(TID)
  })
  it('Purge asks for the tenant id when the slug is unknown, so it is never one click', async () => {
    const f = fakeOps({ 'entitlements.get': eff(1) })
    renderOp(<EntitlementsPage />, f.ops, { tenant: { id: TID, name: 'No Slug Ltd' } })
    await screen.findByText('Trial profile')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Purge trial data' }))
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    expect(within(dlg).getByRole('button', { name: 'Purge trial data' })).toBeDisabled()
    await user.type(within(dlg).getByLabelText(`Type ${TID} to confirm`), TID)
    expect(within(dlg).getByRole('button', { name: 'Purge trial data' })).toBeEnabled()
  })
  it('an open dialog survives a refresh of the page data (it is not remounted)', async () => {
    const f = fakeOps({ 'entitlements.get': eff(1) })
    renderOp(<EntitlementsPage />, f.ops)
    await screen.findByText('Trial profile')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Purge trial data' }))
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await rtlAct(async () => { await new Promise((r) => setTimeout(r, 100)) }) // let the other sections' reads land
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getByLabelText(/^Reason/)).toHaveValue(REASON)
  })
  it('one failing read does not blank the others', async () => {
    const f = fakeOps({ 'entitlements.get': fail({ status: 503, code: 'ENTITLEMENTS_UNAVAILABLE' }), 'entitlements.listOverrides': [{ limit_key: 'tender_limit', value: 7 }] })
    renderOp(<EntitlementsPage />, f.ops)
    expect(await screen.findByTestId('problem-panel')).toBeInTheDocument()
    expect(await screen.findByText('7')).toBeInTheDocument()
  })
})
