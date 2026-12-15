// Branches of the platform-wide operator pages (shortfalls, reconciliation, price book, certifications,
// reports) that the happy-path tests leave out: sparse server data, empty answers, the other row variants,
// and dialogs reopened from a saved draft.
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { storage } from '@bcbp-solutions-fzc-llc/frontend-sdk/storage'
import { ShortfallsPage } from '../../src/operator/presentation/pages/ShortfallsPage'
import { ReconciliationPage } from '../../src/operator/presentation/pages/ReconciliationPage'
import { PriceBookPage } from '../../src/operator/presentation/pages/PriceBookPage'
import { CertificationsPage } from '../../src/operator/presentation/pages/CertificationsPage'
import { ReportsPage } from '../../src/operator/presentation/pages/ReportsPage'
import { startPlatform } from '../fixtures/platform'
import { act, fakeOps, label, REASON, renderOp } from '../fixtures/ops'

afterEach(() => { cleanup(); rs.restoreAllMocks() })
beforeEach(() => { startPlatform(); sessionStorage.clear() })
const P = { platform: true } as const
const RUN = '33333333-3333-4333-8333-333333333333'
const RUN2 = '44444444-4444-4444-8444-444444444444'
const store = () => storage('billing-operator', { area: 'session' })
const seed = (action: string, values: Record<string, string>) => store().set(`draft:${action}`, { values, reason: '' })
const submitOf = (dlg: HTMLElement) => dlg.querySelector('button[type=submit]') as HTMLButtonElement

describe('Shortfall queue: sparse data', () => {
  it('an answer with no items says there is nothing to show', async () => {
    renderOp(<ShortfallsPage />, fakeOps({ 'entitlements.allShortfalls': {} }).ops, P)
    expect(await screen.findByText('Nothing to show yet.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })
  it('a row with no id, tenant, status or version still offers Review, and sends empty ids and version 0', async () => {
    const f = fakeOps({ 'entitlements.allShortfalls': { items: [{ requested: 10, available: 2 }] } })
    renderOp(<ShortfallsPage />, f.ops, P)
    const row = (await screen.findAllByRole('row'))[1]!
    expect(within(row).getByText('10')).toBeInTheDocument()
    expect(within(row).queryByText(/escalated/)).toBeNull()
    await act('Review or resolve', { Status: 'under_review' }, { confirm: 'Review or resolve' })
    await waitFor(() => expect(f.all('entitlements.resolveShortfall')).toHaveLength(1))
    expect(f.last('entitlements.resolveShortfall')!.args.slice(0, 4)).toEqual(['', '', 0, { status: 'under_review', reason: REASON }])
  })
})

describe('Reconciliation: runs, sparse answers and drafts', () => {
  const startBilling = async (user: ReturnType<typeof userEvent.setup>, o: { repair?: boolean } = {}) => {
    await user.click(screen.getAllByRole('button', { name: 'Start run' })[0]!)
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(label('Window start')), '2026-12-01T00:00')
    await user.type(within(dlg).getByLabelText(label('Window end')), '2026-12-05T00:00')
    if (o.repair) await user.click(within(dlg).getByLabelText(label('Repair automatically')))
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Start run' }))
    return dlg
  }
  it('Repair automatically ticked is sent as auto_repair true, with the manual provider chosen', async () => {
    const f = fakeOps({ 'billing.startReconciliation': { run_id: RUN }, 'billing.getReconciliation': { status: 'running' } })
    renderOp(<ReconciliationPage />, f.ops, P)
    await screen.findByText('Reconciliation')
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: 'Start run' })[0]!)
    const dlg = await screen.findByRole('dialog')
    await user.selectOptions(within(dlg).getByLabelText(/^Provider$/), 'manual')
    await user.type(within(dlg).getByLabelText(label('Window start')), '2026-12-01T00:00')
    await user.type(within(dlg).getByLabelText(label('Window end')), '2026-12-05T00:00')
    await user.click(within(dlg).getByLabelText(label('Repair automatically')))
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Start run' }))
    await waitFor(() => expect(f.all('billing.startReconciliation')).toHaveLength(1))
    expect(f.last('billing.startReconciliation')!.args[0]).toMatchObject({ provider: 'manual', auto_repair: true })
  })
  it('a start answer with no run id keeps and opens nothing', async () => {
    const f = fakeOps({ 'billing.startReconciliation': {} })
    renderOp(<ReconciliationPage />, f.ops, P)
    await screen.findByText('Reconciliation')
    const user = userEvent.setup()
    const dlg = await startBilling(user)
    expect(await within(dlg).findByText(/^Done\./)).toBeInTheDocument()
    expect(f.all('billing.getReconciliation')).toHaveLength(0)
    expect(store().get('recon-billing')).toBeUndefined()
  })
  it('a start answer whose run id is not a UUID is not kept or opened', async () => {
    const f = fakeOps({ 'billing.startReconciliation': { run_id: 'run-1' } })
    renderOp(<ReconciliationPage />, f.ops, P)
    await screen.findByText('Reconciliation')
    const user = userEvent.setup()
    const dlg = await startBilling(user)
    expect(await within(dlg).findByText(/^Done\./)).toBeInTheDocument()
    expect(f.all('billing.getReconciliation')).toHaveLength(0)
    expect(store().get('recon-billing')).toBeUndefined()
  })
  it('a usage start answer with no run id keeps nothing', async () => {
    const f = fakeOps({ 'usage.startRecon': {} })
    renderOp(<ReconciliationPage />, f.ops, P)
    await screen.findByText('Reconciliation')
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: 'Start run' })[1]!)
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(label('Month')), '2026-11')
    await user.type(within(dlg).getByLabelText(label('Provider')), 'openai')
    await user.selectOptions(within(dlg).getByLabelText(/^Source$/), 'cur')
    await user.type(within(dlg).getByLabelText(label('Source reference')), 'cur-1')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Start run' }))
    expect(await within(dlg).findByText(/^Done\./)).toBeInTheDocument()
    expect(f.last('usage.startRecon')!.args[0]).toMatchObject({ source_kind: 'cur' })
    expect(f.all('usage.getRecon')).toHaveLength(0)
    expect(store().get('recon-usage')).toBeUndefined()
  })
  it('stored runs are listed with the first selected; choosing another reads that one and moves the highlight', async () => {
    store().set('recon-billing', [RUN, RUN2])
    const f = fakeOps({ 'billing.getReconciliation': (id: string) => ({ status: id === RUN ? 'completed' : 'running', counts: {}, findings: [] }) })
    renderOp(<ReconciliationPage />, f.ops, P)
    const first = await screen.findByRole('button', { name: RUN.slice(0, 8) })
    const second = screen.getByRole('button', { name: RUN2.slice(0, 8) })
    expect(first.className).toContain('btn-primary')
    expect(second.className).not.toContain('btn-primary')
    expect(await screen.findByText(/^completed · \{\}$/)).toBeInTheDocument()
    await userEvent.click(second)
    expect(await screen.findByText(/^running · \{\}$/)).toBeInTheDocument()
    expect(f.last('billing.getReconciliation')?.args[0]).toBe(RUN2)
    expect(second.className).toContain('btn-primary')
    expect(first.className).not.toContain('btn-primary')
  })
  it('a billing run with only a status shows empty counts and no findings', async () => {
    store().set('recon-billing', [RUN])
    renderOp(<ReconciliationPage />, fakeOps({ 'billing.getReconciliation': { status: 'running' } }).ops, P)
    expect(await screen.findByText(/^running · \{\}$/)).toBeInTheDocument()
    expect(screen.queryByText(/repaired/)).toBeNull()
  })
  it('a usage run with only a status shows blank totals; a finding under the threshold is not flagged', async () => {
    store().set('recon-usage', [RUN2])
    const f = fakeOps({ 'usage.getRecon': { status: 'running' } })
    renderOp(<ReconciliationPage />, f.ops, P)
    expect(await screen.findByText(/^running · Δ \(%\)$/)).toBeInTheDocument()
    cleanup()
    renderOp(<ReconciliationPage />, fakeOps({ 'usage.getRecon': { status: 'completed', totals: { delta_tokens: 3, delta_pct: 0.1 }, findings: [{ key: 'model-b', delta_tokens: 3 }] } }).ops, P)
    expect(await screen.findByText('model-b · 3')).toBeInTheDocument()
    expect(screen.queryByText(/over threshold/)).toBeNull()
  })
  it('a billing run finding that was not auto-repaired is not marked repaired', async () => {
    store().set('recon-billing', [RUN])
    renderOp(<ReconciliationPage />, fakeOps({ 'billing.getReconciliation': { status: 'completed', counts: { open: 1 }, findings: [{ kind: 'amount_mismatch', tenant_id: 't-1' }] } }).ops, P)
    expect(await screen.findByText('amount_mismatch · t-1')).toBeInTheDocument()
  })
  it('the dialogs restored from drafts with no values refuse them: the window, and the month', async () => {
    seed('recon.billing', { provider: 'stripe' })
    seed('recon.usage', {})
    renderOp(<ReconciliationPage />, fakeOps().ops, P)
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('button', { name: 'Start run' }))[0]!)
    let dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('alert')).toHaveTextContent('The end must be after the start.')
    expect(submitOf(dlg)).toBeDisabled()
    await user.click(within(dlg).getByRole('button', { name: 'Close' }))
    await user.click(screen.getAllByRole('button', { name: 'Start run' })[1]!)
    dlg = (await screen.findAllByRole('dialog')).find((d) => d.hasAttribute('open') && within(d).queryByLabelText(label('Month')))!
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Enter a month as YYYY-MM.')
    expect(submitOf(dlg)).toBeDisabled()
  })
})

describe('Price book: packs and drafts', () => {
  const fillPack = async (user: ReturnType<typeof userEvent.setup>, dlg: HTMLElement, o: { cap?: string; active?: boolean; provider?: string } = {}) => {
    await user.type(within(dlg).getByLabelText(label('Pack code')), 'BOOST')
    await user.type(within(dlg).getByLabelText(/^Tokens/), '1000000')
    await user.type(within(dlg).getByLabelText(label('Currency')), 'usd')
    await user.type(within(dlg).getByLabelText(label('Amount per unit')), '25.00')
    if (o.provider) await user.selectOptions(within(dlg).getByLabelText(/^Provider$/), o.provider)
    await user.type(within(dlg).getByLabelText(label('Provider price id')), 'price_p')
    if (o.cap) await user.type(within(dlg).getByLabelText(label('Monthly cap')), o.cap)
    if (o.active) await user.click(within(dlg).getByLabelText(label('Active')))
    await user.type(within(dlg).getByLabelText(label('Effective from')), '2027-01-01T00:00')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
  }
  it('Add or change a token pack sends minor units, the monthly cap and the active flag when they are set', async () => {
    const f = fakeOps()
    renderOp(<PriceBookPage />, f.ops, P)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add or change a token pack' }))
    const dlg = await screen.findByRole('dialog')
    await fillPack(user, dlg, { cap: '5000000', active: true, provider: 'manual' })
    await user.click(within(dlg).getByRole('button', { name: 'Save pack BOOST' }))
    await waitFor(() => expect(f.all('billing.upsertPack')).toHaveLength(1))
    expect(f.last('billing.upsertPack')!.args[0]).toEqual({ pack_code: 'BOOST', tokens: 1_000_000, currency: 'USD', amount_minor: 2500, provider: 'manual', provider_price_id: 'price_p', monthly_cap_tokens: 5_000_000, active: true, effective_from: new Date('2027-01-01T00:00').toISOString(), reason: REASON })
  })
  it('without a cap and without ticking Active the pack is sent with no cap and active false', async () => {
    const f = fakeOps()
    renderOp(<PriceBookPage />, f.ops, P)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add or change a token pack' }))
    const dlg = await screen.findByRole('dialog')
    await fillPack(user, dlg)
    await user.click(within(dlg).getByRole('button', { name: 'Save pack BOOST' }))
    await waitFor(() => expect(f.all('billing.upsertPack')).toHaveLength(1))
    const body = f.last('billing.upsertPack')!.args[0] as Record<string, unknown>
    expect(body).toMatchObject({ provider: 'stripe', active: false })
    expect('monthly_cap_tokens' in body).toBe(false)
  })
  it('a pack with a bad amount is refused and nothing is sent', async () => {
    const f = fakeOps()
    renderOp(<PriceBookPage />, f.ops, P)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add or change a token pack' }))
    const dlg = await screen.findByRole('dialog')
    await fillPack(user, dlg)
    await user.type(within(dlg).getByLabelText(label('Amount per unit')), '9') // 25.009: too many decimals
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Enter an amount greater than zero')
    expect(submitOf(dlg)).toBeDisabled()
    expect(f.all('billing.upsertPack')).toHaveLength(0)
  })
  it('a price row draft with a valid currency but no amount refuses the amount', async () => {
    seed('pricebook.price', { currency: 'usd' })
    renderOp(<PriceBookPage />, fakeOps().ops, P)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add price row' }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Enter an amount greater than zero')
    expect(submitOf(dlg)).toBeDisabled()
  })
  it('both dialogs restored from drafts with no values refuse them, with blank names in the confirm labels', async () => {
    seed('pricebook.price', {})
    seed('pricebook.pack', {})
    renderOp(<PriceBookPage />, fakeOps().ops, P)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add price row' }))
    let dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Enter an amount greater than zero')
    expect(submitOf(dlg)).toBeDisabled()
    expect(submitOf(dlg).textContent).toBe('Add  at ')
    await user.click(within(dlg).getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: 'Add or change a token pack' }))
    dlg = (await screen.findAllByRole('dialog')).find((d) => d.hasAttribute('open') && within(d).queryByLabelText(label('Pack code')))!
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Enter an amount greater than zero')
    expect(submitOf(dlg).textContent).toBe('Save pack ')
  })
})

describe('Reconciliation: the kept run list', () => {
  it('opening several runs keeps the newest first, lists a re-opened one once, and stores the order', async () => {
    const f = fakeOps({ 'billing.getReconciliation': { status: 'running' } })
    renderOp(<ReconciliationPage />, f.ops, P)
    const user = userEvent.setup()
    const input = (await screen.findAllByLabelText('Paste a run id'))[0]!
    for (const id of [RUN, RUN2, RUN]) { await user.clear(input); await user.type(input, `${id}{Enter}`) }
    const chips = () => screen.getAllByRole('button').filter((b) => [RUN.slice(0, 8), RUN2.slice(0, 8)].includes(b.textContent ?? '')).map((b) => b.textContent)
    await waitFor(() => expect(chips()).toEqual([RUN.slice(0, 8), RUN2.slice(0, 8)]))
    expect(store().get('recon-billing')).toEqual([RUN, RUN2])
    expect(f.last('billing.getReconciliation')?.args[0]).toBe(RUN)
  })
})

describe('Certifications: the file input and the id list', () => {
  const good = { provider: 'stripe', adapter_version: '1.2.0', suite_version: '9', results: [{ name: 'a', passed: true }] }
  const upload = (input: HTMLElement, text: string) => userEvent.upload(input, new File([text], 'cert.json', { type: 'application/json' }))
  it('clearing the file choice removes the summary and the Submit control', async () => {
    renderOp(<CertificationsPage />, fakeOps().ops, P)
    const input = await screen.findByLabelText('Certification record (JSON)')
    await upload(input, JSON.stringify(good))
    expect(await screen.findByText(/stripe · 1\.2\.0 · 9 · 1 passed, 0 failed/)).toBeInTheDocument()
    fireEvent.change(input, { target: { files: [] } })
    await waitFor(() => expect(screen.queryByText(/1 passed/)).toBeNull())
    expect(screen.queryByRole('button', { name: 'Submit a run' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('a submit answer with no id shows no "keep this id" and adds nothing to the list; one with an id adds it', async () => {
    const f = fakeOps({ 'billing.submitCertification': {} })
    renderOp(<CertificationsPage />, f.ops, P)
    await upload(await screen.findByLabelText('Certification record (JSON)'), JSON.stringify(good))
    await screen.findByText(/1 passed/)
    const { dlg } = await act('Submit a run', {}, { confirm: 'Submit a run' })
    expect(await within(dlg).findByText(/^Done\./)).toBeInTheDocument()
    expect(screen.queryByText('Submitted. Keep this id:')).toBeNull()
    expect(document.querySelectorAll('#cert-ids option')).toHaveLength(0)
    cleanup()
    const g = fakeOps({ 'billing.submitCertification': { id: RUN } })
    renderOp(<CertificationsPage />, g.ops, P)
    await upload(await screen.findByLabelText('Certification record (JSON)'), JSON.stringify(good))
    await screen.findByText(/1 passed/)
    await act('Submit a run', {}, { confirm: 'Submit a run' })
    await screen.findByText(RUN)
    expect([...document.querySelectorAll('#cert-ids option')].map((o) => o.getAttribute('value'))).toEqual([RUN])
  })
  it('a Review dialog restored with no decision cannot be confirmed and has a blank confirm label', async () => {
    seed('certification.review', {})
    renderOp(<CertificationsPage />, fakeOps().ops, P)
    await userEvent.type(await screen.findByLabelText('Certification id'), RUN)
    await userEvent.click(screen.getByRole('button', { name: 'Review' }))
    const dlg = await screen.findByRole('dialog')
    expect(submitOf(dlg)).toBeDisabled()
    expect(submitOf(dlg).textContent?.trim()).toBe('')
  })
})

describe('Reports: sparse data', () => {
  const MONTH = new Date().toISOString().slice(0, 7)
  const base = (over: Record<string, unknown> = {}) => fakeOps({ 'usage.drift': { items: [] }, 'entitlements.listPlans': [], 'usage.trialReport': { rows: [] }, ...over })
  it('trial usage rows show the first 8 characters of the tenant, the plan and the tokens; a row with no fields is blank', async () => {
    const f = base({ 'usage.trialReport': { rows: [{ tenant_id: 'abcdef12-3456', plan_code: 'pro', trial_profile_tokens_used: 4200 }, {}] } })
    renderOp(<ReportsPage />, f.ops, P)
    expect(await screen.findByText('abcdef12')).toBeInTheDocument()
    expect(screen.getByText('4200')).toBeInTheDocument()
    expect(f.last('usage.trialReport')?.args[0]).toBe(MONTH)
    expect((await screen.findAllByRole('row')).slice(1)).toHaveLength(2)
  })
  it('a trial report with no rows shows an empty table', async () => {
    renderOp(<ReportsPage />, base({ 'usage.trialReport': {} }).ops, P)
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect((await screen.findAllByRole('row')).slice(1)).toHaveLength(0)
  })
  it('drift with no items says nothing to show; an item with no tenant or counts is listed with blanks and is not frozen', async () => {
    renderOp(<ReportsPage />, base({ 'usage.drift': {} }).ops, P)
    expect(await screen.findByText('Nothing to show yet.')).toBeInTheDocument()
    cleanup()
    renderOp(<ReportsPage />, base({ 'usage.drift': { items: [{ target: 'edge' }] } }).ops, P)
    const li = await screen.findByText(/edge/, { selector: 'li' })
    expect(li.textContent).not.toContain('frozen')
  })
  it('the plan cache lists plans given as strings, as objects with a code, and ignores an answer that is not a list', async () => {
    renderOp(<ReportsPage />, base({ 'entitlements.listPlans': ['starter', { code: 'team' }, { name: 'no code here' }, 'pro'] }).ops, P)
    const items = (await screen.findAllByRole('button', { name: 'Refresh' }))
    expect(items).toHaveLength(4) // the object with no code is listed under an empty name
    for (const code of ['starter', 'team', 'pro']) expect(screen.getByText(code, { selector: 'li' })).toBeInTheDocument()
    cleanup()
    renderOp(<ReportsPage />, base({ 'entitlements.listPlans': { not: 'a list' } }).ops, P)
    await screen.findByText('Plan cache')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull())
  })
  it('a download that fails with something that is not an API failure shows a generic panel and saves nothing', async () => {
    const clicks: string[] = []
    ;(URL as unknown as Record<string, unknown>).createObjectURL = () => 'blob:x'
    ;(URL as unknown as Record<string, unknown>).revokeObjectURL = () => undefined
    rs.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicks.push(this.download) })
    renderOp(<ReportsPage />, base({ csv: new Error('ECONNRESET with internals') }).ops, P)
    await userEvent.click(await screen.findByRole('button', { name: 'Trial add-ons (CSV)' }))
    expect(await screen.findByTestId('problem-panel')).toBeInTheDocument()
    expect(screen.queryByText(/ECONNRESET/)).toBeNull()
    expect(clicks).toHaveLength(0)
  })
})
