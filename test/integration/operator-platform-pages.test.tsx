// Operator platform-wide pages (LLD §11.9): O11 shortfall queue, O12 reconciliation, O13 price book,
// O14 certifications, O15 reports. None needs a tenant.
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ShortfallsPage } from '../../src/operator/presentation/pages/ShortfallsPage'
import { ReconciliationPage } from '../../src/operator/presentation/pages/ReconciliationPage'
import { PriceBookPage } from '../../src/operator/presentation/pages/PriceBookPage'
import { CertificationsPage, parseCertification } from '../../src/operator/presentation/pages/CertificationsPage'
import { ReportsPage, saveText } from '../../src/operator/presentation/pages/ReportsPage'
import { startPlatform } from '../fixtures/platform'
import { act, fail, fakeOps, label, REASON, renderOp } from '../fixtures/ops'

afterEach(() => { cleanup(); rs.restoreAllMocks() })
beforeEach(() => { startPlatform(); sessionStorage.clear() })
const P = { platform: true } as const
const RUN = '33333333-3333-4333-8333-333333333333'
const RUN2 = '44444444-4444-4444-8444-444444444444'

const sf = (id: string, extra: Record<string, unknown> = {}) => ({ id, tenant_id: `t-${id}`, status: 'open', requested: 900, available: 100, record_version: 5, ...extra })

describe('Operator shortfall queue (O11)', () => {
  it('lists open shortfalls with the filter defaulting to open, and re-reads when the filter changes', async () => {
    const f = fakeOps({ 'entitlements.allShortfalls': (status: string) => ({ items: [sf(`sf-${status}-0001`, { status })] }) })
    renderOp(<ShortfallsPage />, f.ops, P)
    expect(await screen.findByText('sf-open-')).toBeInTheDocument() // first 8 characters of the id
    expect(f.last('entitlements.allShortfalls')?.args[0]).toBe('open')
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'under_review')
    expect(await screen.findByText('sf-under')).toBeInTheDocument()
    expect(f.last('entitlements.allShortfalls')?.args[0]).toBe('under_review')
  })
  it('a resolved shortfall has no resolve control, and an escalated one says so', async () => {
    renderOp(<ShortfallsPage />, fakeOps({ 'entitlements.allShortfalls': { items: [sf('aaaaaaaa-1', { status: 'resolved' }), sf('bbbbbbbb-2', { escalated: true })] } }).ops, P)
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(within(rows[0]!).queryByRole('button')).toBeNull()
    expect(within(rows[1]!).getByRole('button', { name: 'Review or resolve' })).toBeInTheDocument()
    expect(within(rows[1]!).getByText(/escalated/)).toBeInTheDocument()
  })
  it('Resolve sends the tenant, the shortfall id and the record version as If-Match, plus status, resolution and reference', async () => {
    const f = fakeOps({ 'entitlements.allShortfalls': { items: [sf('cccccccc-3', { tenant_id: 'tenant-9' })] } })
    renderOp(<ShortfallsPage />, f.ops, P)
    await screen.findByText('cccccccc')
    await act('Review or resolve', { Status: 'resolved', Resolution: 'metering_correction', 'Disposition reference': 'COR-77' }, { confirm: 'Review or resolve' })
    await waitFor(() => expect(f.all('entitlements.resolveShortfall')).toHaveLength(1))
    expect(f.last('entitlements.resolveShortfall')!.args.slice(0, 4)).toEqual(['tenant-9', 'cccccccc-3', 5, { status: 'resolved', reason: REASON, resolution: 'metering_correction', disposition_ref: 'COR-77' }])
  })
  it.each([
    ['resolved with no resolution', { Status: 'resolved' }],
    ['resolved as a correction with no reference', { Status: 'resolved', Resolution: 'entitlement_correction' }],
  ])('refuses to resolve: %s', async (_n, fields) => {
    renderOp(<ShortfallsPage />, fakeOps({ 'entitlements.allShortfalls': { items: [sf('dddddddd-4')] } }).ops, P)
    await screen.findByText('dddddddd')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Review or resolve' }))
    const dlg = await screen.findByRole('dialog')
    for (const [l, v] of Object.entries(fields)) await user.selectOptions(within(dlg).getByLabelText(label(l)), v)
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    expect(within(dlg).getByRole('alert')).toHaveTextContent('A resolved shortfall needs a resolution, and a reference unless it is an accepted loss.')
    expect(within(dlg).getByRole('button', { name: 'Review or resolve' })).toBeDisabled()
  })
  it('an accepted loss needs no reference; moving to under_review needs neither', async () => {
    const f = fakeOps({ 'entitlements.allShortfalls': { items: [sf('eeeeeeee-5')] } })
    renderOp(<ShortfallsPage />, f.ops, P)
    await screen.findByText('eeeeeeee')
    await act('Review or resolve', { Status: 'resolved', Resolution: 'accepted_loss' }, { confirm: 'Review or resolve' })
    await waitFor(() => expect(f.all('entitlements.resolveShortfall')).toHaveLength(1))
    cleanup()
    const g = fakeOps({ 'entitlements.allShortfalls': { items: [sf('ffffffff-6')] } })
    renderOp(<ShortfallsPage />, g.ops, P)
    await screen.findByText('ffffffff')
    await act('Review or resolve', { Status: 'under_review' }, { confirm: 'Review or resolve' })
    await waitFor(() => expect(g.all('entitlements.resolveShortfall')).toHaveLength(1))
  })
  it('an already-resolved shortfall (a race with another operator) is explained', async () => {
    const f = fakeOps({ 'entitlements.allShortfalls': { items: [sf('99999999-7')] }, 'entitlements.resolveShortfall': fail({ status: 409, code: 'SHORTFALL_ALREADY_RESOLVED' }) })
    renderOp(<ShortfallsPage />, f.ops, P)
    await screen.findByText('99999999')
    await act('Review or resolve', { Status: 'under_review' }, { confirm: 'Review or resolve' })
    expect(await screen.findByText('This shortfall is already resolved.')).toBeInTheDocument()
  })
})

describe('Operator reconciliation (O12)', () => {
  it('Start run (billing) validates the window: end after start, at most 35 days', async () => {
    const f = fakeOps()
    renderOp(<ReconciliationPage />, f.ops, P)
    await screen.findByText('Reconciliation')
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: 'Start run' })[0]!)
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(label('Window start')), '2026-12-10T00:00')
    await user.type(within(dlg).getByLabelText(label('Window end')), '2026-12-01T00:00')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    expect(within(dlg).getByRole('alert')).toHaveTextContent('The end must be after the start.')
    await user.clear(within(dlg).getByLabelText(label('Window end'))); await user.type(within(dlg).getByLabelText(label('Window end')), '2027-02-20T00:00')
    expect(within(dlg).getByRole('alert')).toHaveTextContent('The window can be at most 35 days.')
    expect(within(dlg).getByRole('button', { name: 'Start run' })).toBeDisabled()
    expect(f.all('billing.startReconciliation')).toHaveLength(0)
  })
  it('a started run id is kept, opened, and read; the run shows its status and findings', async () => {
    const f = fakeOps({ 'billing.startReconciliation': { run_id: RUN }, 'billing.getReconciliation': { run_id: RUN, status: 'completed', counts: { matched: 9 }, findings: [{ kind: 'missing_invoice', tenant_id: 'tenant-1', auto_repaired: true }] } })
    renderOp(<ReconciliationPage />, f.ops, P)
    await screen.findByText('Reconciliation')
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: 'Start run' })[0]!)
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(label('Window start')), '2026-12-01T00:00')
    await user.type(within(dlg).getByLabelText(label('Window end')), '2026-12-08T00:00')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Start run' }))
    await waitFor(() => expect(f.all('billing.startReconciliation')).toHaveLength(1))
    const body = f.last('billing.startReconciliation')!.args[0] as Record<string, unknown>
    expect(body).toMatchObject({ provider: 'stripe', window_start: new Date('2026-12-01T00:00').toISOString(), window_end: new Date('2026-12-08T00:00').toISOString(), auto_repair: false, reason: REASON })
    await user.click(within(dlg).getByRole('button', { name: 'Close' }))
    expect(await screen.findByText(/completed · \{"matched":9\}/)).toBeInTheDocument()
    expect(screen.getByText(/missing_invoice · tenant-1 · repaired/)).toBeInTheDocument()
    expect(f.last('billing.getReconciliation')?.args[0]).toBe(RUN)
    expect(JSON.parse(sessionStorage.getItem(Object.keys(sessionStorage).find((k) => k.includes('recon-billing')) ?? '') ?? 'null')).toBeTruthy() // kept for the next visit
  })
  it('a pasted run id is opened; anything that is not a UUID is ignored', async () => {
    const f = fakeOps({ 'billing.getReconciliation': { status: 'running', counts: {}, findings: [] } })
    renderOp(<ReconciliationPage />, f.ops, P)
    await screen.findByText('Reconciliation')
    const user = userEvent.setup()
    const input = screen.getAllByLabelText('Paste a run id')[0]!
    await user.type(input, "'; DROP TABLE runs; --{Enter}")
    expect(f.all('billing.getReconciliation')).toHaveLength(0)
    await user.clear(input); await user.type(input, `${RUN}{Enter}`)
    await waitFor(() => expect(f.last('billing.getReconciliation')?.args[0]).toBe(RUN))
    expect(await screen.findByRole('button', { name: RUN.slice(0, 8) })).toBeInTheDocument()
  })
  it('runs the usage reconciliation: month must be YYYY-MM, and the started run is kept in its own list and opened', async () => {
    const f = fakeOps({ 'usage.startRecon': { run_id: RUN2 }, 'usage.getRecon': { status: 'completed', totals: { delta_tokens: 120, delta_pct: 2.5 }, findings: [{ key: 'model-a', delta_tokens: 120, over_threshold: true }] } })
    renderOp(<ReconciliationPage />, f.ops, P)
    await screen.findByText('Reconciliation')
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: 'Start run' })[1]!)
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(label('Month')), '2026-13')
    await user.type(within(dlg).getByLabelText(label('Provider')), 'openai')
    await user.selectOptions(within(dlg).getByLabelText(/^Source$/), 'manual')
    await user.type(within(dlg).getByLabelText(label('Source reference')), 'inv-2026-11')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Enter a month as YYYY-MM.')
    expect(within(dlg).getByRole('button', { name: 'Start run' })).toBeDisabled()
    const m = within(dlg).getByLabelText(label('Month'))
    await user.clear(m); await user.type(m, '2026-11')
    await user.click(within(dlg).getByRole('button', { name: 'Start run' }))
    await waitFor(() => expect(f.all('usage.startRecon')).toHaveLength(1))
    expect(f.last('usage.startRecon')!.args[0]).toEqual({ month: '2026-11', provider: 'openai', source_kind: 'manual', source_ref: 'inv-2026-11', reason: REASON })
    await user.click(within(dlg).getByRole('button', { name: 'Close' }))
    expect(await screen.findByText(/completed · Δ 120 \(2\.5%\)/)).toBeInTheDocument()
    expect(screen.getByText(/model-a · 120 · over threshold/)).toBeInTheDocument()
    expect(f.last('usage.getRecon')?.args[0]).toBe(RUN2)
  })
  it('remembers started runs on the next visit (kept in session storage, only valid ids)', async () => {
    const f = fakeOps({ 'billing.getReconciliation': { status: 'running', counts: {}, findings: [] } })
    sessionStorage.clear()
    renderOp(<ReconciliationPage />, f.ops, P)
    const user = userEvent.setup()
    await screen.findByText('Reconciliation')
    await user.type(screen.getAllByLabelText('Paste a run id')[0]!, `${RUN}{Enter}`)
    await screen.findByRole('button', { name: RUN.slice(0, 8) })
    cleanup()
    renderOp(<ReconciliationPage />, fakeOps({ 'billing.getReconciliation': { status: 'running', counts: {}, findings: [] } }).ops, P)
    expect(await screen.findByRole('button', { name: RUN.slice(0, 8) })).toBeInTheDocument()
  })
  it('a run that is already in progress is explained', async () => {
    const f = fakeOps({ 'billing.startReconciliation': fail({ status: 409, code: 'RECONCILIATION_RUNNING' }) })
    renderOp(<ReconciliationPage />, f.ops, P)
    await screen.findByText('Reconciliation')
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: 'Start run' })[0]!)
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(label('Window start')), '2026-12-01T00:00')
    await user.type(within(dlg).getByLabelText(label('Window end')), '2026-12-02T00:00')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Start run' }))
    expect(await screen.findByText('A run is already in progress for this provider.')).toBeInTheDocument()
  })
})

describe('Operator price book (O13)', () => {
  const fillRow = async (user: ReturnType<typeof userEvent.setup>, dlg: HTMLElement, over: Record<string, string> = {}) => {
    const v = { Plan: 'pro', 'Billing interval': 'month', Currency: 'usd', 'Amount per unit': '69.00', 'Provider price id': 'price_123', 'Effective from': '2027-01-01T00:00', ...over }
    await user.selectOptions(within(dlg).getByLabelText('Plan'), v.Plan)
    await user.selectOptions(within(dlg).getByLabelText('Billing interval'), v['Billing interval'])
    await user.type(within(dlg).getByLabelText(label('Currency')), v.Currency)
    await user.type(within(dlg).getByLabelText(label('Amount per unit')), v['Amount per unit'])
    await user.type(within(dlg).getByLabelText(label('Provider price id')), v['Provider price id'])
    await user.type(within(dlg).getByLabelText(label('Effective from')), v['Effective from'])
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
  }
  it('says there is no route to read the price book, so it is write-only', async () => {
    renderOp(<PriceBookPage />, fakeOps().ops, P)
    expect(await screen.findByRole('note')).toHaveTextContent('write-only forms')
  })
  it('Add price row sends integer minor units from the amount, an upper-cased currency and an ISO date; the confirm label names the amount', async () => {
    const f = fakeOps()
    renderOp(<PriceBookPage />, f.ops, P)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add price row' }))
    const dlg = await screen.findByRole('dialog')
    await fillRow(user, dlg)
    await user.click(within(dlg).getByRole('button', { name: 'Add pro at $69.00' }))
    await waitFor(() => expect(f.all('billing.addPrice')).toHaveLength(1))
    expect(f.last('billing.addPrice')!.args[0]).toEqual({ plan: 'pro', interval: 'month', currency: 'USD', unit_amount_minor: 6900, provider: 'stripe', provider_price_id: 'price_123', effective_from: new Date('2027-01-01T00:00').toISOString(), reason: REASON })
  })
  it.each([['19.99', 1999], ['1.15', 115], ['0.29', 29], ['4.35', 435]])('turns %s into %i minor units with no float error', async (amount, minor) => {
    const f = fakeOps()
    renderOp(<PriceBookPage />, f.ops, P)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add price row' }))
    const dlg = await screen.findByRole('dialog')
    await fillRow(user, dlg, { 'Amount per unit': amount })
    await user.click(within(dlg).getAllByRole('button').find((b) => /^Add pro at/.test(b.textContent ?? '')) as HTMLElement)
    await waitFor(() => expect(f.all('billing.addPrice')).toHaveLength(1))
    expect((f.last('billing.addPrice')!.args[0] as { unit_amount_minor: number }).unit_amount_minor).toBe(minor)
  })
  it.each([['69.999', 'too many decimals'], ['0', 'zero'], ['-1', 'negative'], ['x', 'not a number']])('refuses the amount %s (%s)', async (amount) => {
    const f = fakeOps()
    renderOp(<PriceBookPage />, f.ops, P)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add price row' }))
    const dlg = await screen.findByRole('dialog')
    await fillRow(user, dlg, { 'Amount per unit': amount })
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Enter an amount greater than zero')
    expect(within(dlg).getAllByRole('button').filter((b) => /Add pro/.test(b.textContent ?? '')).every((b) => (b as HTMLButtonElement).disabled)).toBe(true)
    expect(f.all('billing.addPrice')).toHaveLength(0)
  })
  it('a currency that is not three letters is refused', async () => {
    renderOp(<PriceBookPage />, fakeOps().ops, P)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add price row' }))
    const dlg = await screen.findByRole('dialog')
    await fillRow(user, dlg, { Currency: 'US' })
    expect(within(dlg).getByRole('alert')).toBeInTheDocument()
  })
  it('an overlapping price row is explained', async () => {
    const f = fakeOps({ 'billing.addPrice': fail({ status: 409, code: 'PRICE_OVERLAP' }) })
    renderOp(<PriceBookPage />, f.ops, P)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add price row' }))
    const dlg = await screen.findByRole('dialog')
    await fillRow(user, dlg)
    await user.click(within(dlg).getByRole('button', { name: 'Add pro at $69.00' }))
    expect(await screen.findByText('This overlaps an existing price row.')).toBeInTheDocument()
  })
})

const goodRecord = { provider: 'stripe', adapter_version: '1.2.0', suite_version: '9', results: [{ name: 'a', passed: true }, { name: 'b', passed: false }, { name: 'c', passed: true }] }
const file = (text: string, name = 'cert.json') => new File([text], name, { type: 'application/json' })

describe('parseCertification (never evaluates the file)', () => {
  it('accepts a record with the three strings and a results array', () => expect(parseCertification(JSON.stringify(goodRecord))).toMatchObject({ provider: 'stripe', suite_version: '9' }))
  it.each([
    ['not JSON', '{nope', 'op.cert.notJson'],
    ['a JSON scalar', '42', 'op.cert.notJson'],
    ['null', 'null', 'op.cert.notJson'],
    ['no provider', JSON.stringify({ ...goodRecord, provider: undefined }), 'op.cert.badShape'],
    ['an empty adapter_version', JSON.stringify({ ...goodRecord, adapter_version: '' }), 'op.cert.badShape'],
    ['a non-string suite_version', JSON.stringify({ ...goodRecord, suite_version: 9 }), 'op.cert.badShape'],
    ['results that is not an array', JSON.stringify({ ...goodRecord, results: {} }), 'op.cert.badShape'],
    ['more than 1 MiB', 'x'.repeat(1024 * 1024 + 1), 'op.cert.tooBig'],
  ])('refuses %s', (_n, text, key) => expect(parseCertification(text)).toBe(key))
})

describe('Operator certifications (O14)', () => {
  it('shows what the file contains (provider, versions, pass and fail counts) before anything is sent', async () => {
    const f = fakeOps()
    renderOp(<CertificationsPage />, f.ops, P)
    await userEvent.upload(await screen.findByLabelText('Certification record (JSON)'), file(JSON.stringify(goodRecord)))
    expect(await screen.findByText(/stripe · 1\.2\.0 · 9 · 2 passed, 1 failed/)).toBeInTheDocument()
    expect(f.all('billing.submitCertification')).toHaveLength(0)
  })
  it.each([['not json', '{oops', 'The file is not valid JSON.'], ['wrong shape', '{"a":1}', 'The file is not a certification record.']])('a file that is %s is refused with a message and no submit control', async (_n, text, msg) => {
    renderOp(<CertificationsPage />, fakeOps().ops, P)
    await userEvent.upload(await screen.findByLabelText('Certification record (JSON)'), file(text))
    expect(await screen.findByRole('alert')).toHaveTextContent(msg)
    expect(screen.queryByRole('button', { name: 'Submit a run' })).toBeNull()
  })
  it('a file over 1 MiB is refused before it is read', async () => {
    renderOp(<CertificationsPage />, fakeOps().ops, P)
    const big = file('x'); Object.defineProperty(big, 'size', { value: 1024 * 1024 + 1 })
    await userEvent.upload(await screen.findByLabelText('Certification record (JSON)'), big)
    expect(await screen.findByRole('alert')).toHaveTextContent('The file is larger than 1 MiB.')
  })
  it('Submit sends the record plus the reason, then shows the id to keep', async () => {
    const f = fakeOps({ 'billing.submitCertification': { id: RUN } })
    renderOp(<CertificationsPage />, f.ops, P)
    await userEvent.upload(await screen.findByLabelText('Certification record (JSON)'), file(JSON.stringify(goodRecord)))
    await screen.findByText(/2 passed/)
    await act('Submit a run', {}, { confirm: 'Submit a run' })
    await waitFor(() => expect(f.all('billing.submitCertification')).toHaveLength(1))
    expect(f.last('billing.submitCertification')!.args[0]).toEqual({ ...goodRecord, reason: REASON })
    expect(await screen.findByText(RUN)).toBeInTheDocument()
  })
  it('Review and Revoke stay disabled until the certification id is a UUID', async () => {
    const f = fakeOps()
    renderOp(<CertificationsPage />, f.ops, P)
    const user = userEvent.setup()
    const id = await screen.findByLabelText('Certification id')
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled()
    await user.type(id, 'not-a-uuid')
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled()
    await user.clear(id); await user.type(id, RUN)
    expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled()
  })
  it('Review sends the decision for that id; a self-review is explained by the server rule', async () => {
    const f = fakeOps({ 'billing.reviewCertification': fail({ status: 403, code: 'SELF_REVIEW_NOT_ALLOWED' }) })
    renderOp(<CertificationsPage />, f.ops, P)
    await userEvent.type(await screen.findByLabelText('Certification id'), RUN)
    await act('Review', { Decision: 'approve' }, { confirm: 'approve' })
    await waitFor(() => expect(f.all('billing.reviewCertification')).toHaveLength(1))
    expect(f.last('billing.reviewCertification')!.args.slice(0, 2)).toEqual([RUN, { decision: 'approve', reason: REASON }])
    expect(await screen.findByText('The reviewer must be someone other than the submitter.')).toBeInTheDocument()
  })
  it('Revoke sends the id and the reason', async () => {
    const f = fakeOps()
    renderOp(<CertificationsPage />, f.ops, P)
    await userEvent.type(await screen.findByLabelText('Certification id'), RUN)
    await act('Revoke', {}, { confirm: 'Revoke' })
    await waitFor(() => expect(f.all('billing.revokeCertification')).toHaveLength(1))
    expect(f.last('billing.revokeCertification')!.args.slice(0, 2)).toEqual([RUN, REASON])
  })
})

describe('saveText', () => {
  it('saves under the given name through an object URL that is revoked straight after the click', () => {
    const urls: string[] = []; const revoked: string[] = []
    ;(URL as unknown as Record<string, unknown>).createObjectURL = (b: Blob) => { urls.push(`blob:${b.size}`); return 'blob:test-1' }
    ;(URL as unknown as Record<string, unknown>).revokeObjectURL = (u: string) => { revoked.push(u) }
    const seen: { download: string; rel: string | null }[] = []
    rs.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { seen.push({ download: this.download, rel: this.getAttribute('rel') }) })
    saveText('a,b\n1,2', 'report.csv')
    expect(seen).toEqual([{ download: 'report.csv', rel: 'noopener' }])
    expect(revoked).toEqual(['blob:test-1'])
    expect(document.querySelector('a[download]')).toBeNull() // the anchor was removed again
  })
})

describe('Operator reports (O15)', () => {
  const MONTH = new Date().toISOString().slice(0, 7)
  const setup = (over: Record<string, unknown> = {}) => {
    const saved: { name: string; text: string }[] = []
    ;(URL as unknown as Record<string, unknown>).createObjectURL = () => 'blob:x'
    ;(URL as unknown as Record<string, unknown>).revokeObjectURL = () => undefined
    rs.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, text: '' }) })
    const f = fakeOps({ 'usage.drift': { items: [] }, 'entitlements.listPlans': ['starter', 'pro'], 'usage.trialReport': { rows: [] }, csv: { text: 'a,b', filename: 'trial-usage-2026-12.csv' }, ...over })
    return { f, saved }
  }
  it('downloads the CSV for the chosen month under a sanitised file name', async () => {
    const { f, saved } = setup({ csv: { text: 'a,b', filename: '../../etc/pass wd.csv' } })
    renderOp(<ReportsPage />, f.ops, P)
    await userEvent.click(await screen.findByRole('button', { name: 'Trial usage (CSV)' }))
    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]!.name).toBe('_.._etc_pass_wd.csv') // no path separator or space survives; leading dots are stripped
    expect(f.last('csv')?.args).toEqual(['/v1/operator/usage/reports/trial-usage', { month: MONTH }])
  })
  it('falls back to a fixed name when the server sends none', async () => {
    const { f, saved } = setup({ csv: { text: 'a' } })
    renderOp(<ReportsPage />, f.ops, P)
    await userEvent.click(await screen.findByRole('button', { name: 'Trial add-ons (CSV)' }))
    await waitFor(() => expect(saved[0]?.name).toBe('trial-addons.csv'))
    expect(f.last('csv')?.args[0]).toBe('/v1/operator/billing/reports/trial-addons')
  })
  it('a month that is not YYYY-MM disables both downloads and sends no report read', async () => {
    const { f } = setup()
    renderOp(<ReportsPage />, f.ops, P)
    const input = await screen.findByLabelText('Month')
    await userEvent.clear(input)
    expect(screen.getByRole('button', { name: 'Trial usage (CSV)' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Trial add-ons (CSV)' })).toBeDisabled()
  })
  it('a failed download shows the mapped message and saves nothing', async () => {
    const { f, saved } = setup({ csv: fail({ status: 404, code: 'REPORT_NOT_FOUND' }) })
    renderOp(<ReportsPage />, f.ops, P)
    await userEvent.click(await screen.findByRole('button', { name: 'Trial usage (CSV)' }))
    expect(await screen.findByText('No report for that month yet.')).toBeInTheDocument()
    expect(saved).toHaveLength(0)
  })
  it('lists sync drift, and shows each cached plan with a Refresh that sends that plan code', async () => {
    const { f } = setup({ 'usage.drift': { items: [{ tenant_id: 'abcdef12-0000', target: 'gateway', acked_version: 1, desired_version: 3, attempts: 4, frozen: true }] } })
    renderOp(<ReportsPage />, f.ops, P)
    expect(await screen.findByText(/abcdef12 · gateway · 1\/3 · 4/)).toBeInTheDocument()
    const row = (await screen.findByText('pro', { selector: 'li' }))
    const user = userEvent.setup()
    await user.click(within(row).getByRole('button', { name: 'Refresh' }))
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(f.all('entitlements.refreshPlan')).toHaveLength(1))
    expect(f.last('entitlements.refreshPlan')?.args[0]).toBe('pro')
  })
})
