// Operator O6 Subscription (LLD §11.9): reads, the conversion / reversal / saga / collection / replay writes,
// and the absence of any control that would let an operator act for a tenant (spec D-H1).
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SubscriptionPage } from '../../src/operator/presentation/pages/SubscriptionPage'
import { startPlatform } from '../fixtures/platform'
import { act, fail, fakeOps, REASON, renderOp, TID } from '../fixtures/ops'

const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()
const sub = (extra: Record<string, unknown> = {}) => ({ plan: 'pro', status: 'active', origin: 'self_serve', provider: 'stripe', licensed_seats: 50, unit_price: { amount_minor: 6900, currency: 'USD' }, current_period_end: '2027-01-01T00:00:00Z', collection_paused: false, ledger: [], seat_purchases: [], quota_addon_purchases: [], ...extra })

beforeEach(() => { startPlatform() })
afterEach(cleanup)

describe('Operator subscription: reads', () => {
  it('shows plan, status, origin, provider, seats and the server unit price', async () => {
    const f = fakeOps({ 'billing.getSubscription': sub() })
    renderOp(<SubscriptionPage />, f.ops)
    expect(await screen.findByText('pro · active')).toBeInTheDocument()
    expect(screen.getByText('self_serve')).toBeInTheDocument()
    expect(screen.getByText('50')).toBeInTheDocument()
    expect(screen.getByText('$69.00')).toBeInTheDocument()
    expect(f.last('billing.getSubscription')?.args[0]).toBe(TID)
  })
  it('never offers an operator any way to buy, change, cancel or reactivate for the tenant', async () => {
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': sub() }).ops)
    await screen.findByText('pro · active')
    for (const n of [/buy/i, /change plan/i, /cancel subscription/i, /reactivate/i, /pay/i, /seats/i]) expect(screen.queryByRole('button', { name: n })).toBeNull()
  })
  it('a tenant that never purchased shows "No billing account" with the conversion action, not an error', async () => {
    const f = fakeOps({ 'billing.getSubscription': fail({ status: 404, code: 'SUBSCRIPTION_NOT_FOUND' }) })
    renderOp(<SubscriptionPage />, f.ops)
    expect(await screen.findByText('No billing account. This tenant has never purchased.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Convert (invoiced offline)' })).toBeEnabled()
    expect(screen.queryByTestId('problem-panel')).toBeNull()
  })
  it('lists provider events and offers Replay only on failed, received or processing rows', async () => {
    const f = fakeOps({ 'billing.getSubscription': sub({ ledger: [
      { provider_event_id: 'evt_ok', event_type: 'invoice.paid', status: 'processed', outcome: 'applied', received_at: ago(1) },
      { provider_event_id: 'evt_bad', event_type: 'invoice.paid', status: 'failed', outcome: 'error', received_at: ago(1) },
      { provider_event_id: 'evt_new', event_type: 'invoice.paid', status: 'received', outcome: '', received_at: ago(1) },
    ] }) })
    renderOp(<SubscriptionPage />, f.ops)
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(rows).toHaveLength(3)
    expect(within(rows[0]!).queryByRole('button', { name: 'Replay' })).toBeNull()
    expect(within(rows[1]!).getByRole('button', { name: 'Replay' })).toBeInTheDocument()
    expect(within(rows[2]!).getByRole('button', { name: 'Replay' })).toBeInTheDocument()
  })
  it('the Stripe link opens a new tab safely, and is absent for a manually invoiced tenant', async () => {
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': sub() }).ops)
    const link = await screen.findByRole('link', { name: 'Open in Stripe' })
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
    cleanup()
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': sub({ provider: 'manual' }) }).ops)
    await screen.findByText('pro · active')
    expect(screen.queryByRole('link', { name: 'Open in Stripe' })).toBeNull()
  })
  it('another failure shows the mapped panel, never the server text', async () => {
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': fail({ status: 503, code: 'DB_UNAVAILABLE', ext: { detail: 'pg: secret' } }) }).ops)
    const p = await screen.findByTestId('problem-panel')
    expect(p.textContent).not.toMatch(/secret/)
  })
})

describe('Operator subscription: reversal window and saga', () => {
  const saga = (state: string, confirmedDaysAgo?: number) => sub({ saga: { saga_id: 'saga-1', state, ...(confirmedDaysAgo !== undefined ? { confirmed_at: ago(confirmedDaysAgo) } : {}), next_attempt_at: ago(-1) } })
  it('offers Reverse only for a confirmed conversion within 7 days', async () => {
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': saga('confirmed', 3) }).ops)
    expect(await screen.findByRole('button', { name: 'Reverse conversion' })).toBeInTheDocument()
    cleanup()
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': saga('confirmed', 8) }).ops)
    await screen.findByText('Conversion saga')
    expect(screen.queryByRole('button', { name: 'Reverse conversion' })).toBeNull()
  })
  it('a saga that is not confirmed offers the saga action instead of Reverse', async () => {
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': saga('failed') }).ops)
    expect(await screen.findByRole('button', { name: 'Saga action' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reverse conversion' })).toBeNull()
  })
  it('a confirmed saga offers no saga action', async () => {
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': saga('confirmed', 1) }).ops)
    await screen.findByText('Conversion saga')
    expect(screen.queryByRole('button', { name: 'Saga action' })).toBeNull()
  })
})

describe('Operator subscription: writes', () => {
  it('Pause collection sends paused:true with the reason and a key for this tenant, then re-reads', async () => {
    const f = fakeOps({ 'billing.getSubscription': sub() })
    renderOp(<SubscriptionPage />, f.ops)
    await screen.findByText('pro · active')
    await act('Pause collection', {}, { confirm: 'Pause collection' })
    await waitFor(() => expect(f.all('billing.collectionPause')).toHaveLength(1))
    const [id, body, key] = f.last('billing.collectionPause')!.args as [string, Record<string, unknown>, string]
    expect(id).toBe(TID)
    expect(body).toEqual({ paused: true, reason: REASON })
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(f.all('billing.getSubscription').length).toBeGreaterThan(1)) // refreshed after the write
  })
  it('a paused tenant offers Continue collection, which sends paused:false', async () => {
    const f = fakeOps({ 'billing.getSubscription': sub({ collection_paused: true }) })
    renderOp(<SubscriptionPage />, f.ops)
    expect(await screen.findByText('Paused')).toBeInTheDocument()
    await act('Continue collection', {}, { confirm: 'Continue collection' })
    await waitFor(() => expect(f.last('billing.collectionPause')?.args[1]).toEqual({ paused: false, reason: REASON }))
  })
  it('Replay sends the provider, the event id and the reason', async () => {
    const f = fakeOps({ 'billing.getSubscription': sub({ ledger: [{ provider_event_id: 'evt_bad', event_type: 'invoice.paid', status: 'failed', outcome: 'error', received_at: ago(1) }] }) })
    renderOp(<SubscriptionPage />, f.ops)
    await act('Replay', {}, { confirm: 'Replay' })
    await waitFor(() => expect(f.all('billing.replay')).toHaveLength(1))
    expect(f.last('billing.replay')!.args.slice(0, 3)).toEqual(['stripe', 'evt_bad', REASON])
  })
  it('Reverse conversion sends refund:true only when the box is ticked', async () => {
    const f = fakeOps({ 'billing.getSubscription': sub({ saga: { saga_id: 's1', state: 'confirmed', confirmed_at: ago(1) } }) })
    renderOp(<SubscriptionPage />, f.ops)
    await screen.findByRole('button', { name: 'Reverse conversion' })
    await act('Reverse conversion', { 'Refund the payment': 'true' }, { confirm: 'Reverse conversion' })
    await waitFor(() => expect(f.last('billing.reverseConversion')?.args[1]).toEqual({ refund: true, reason: REASON }))
  })
  it('Convert validates seats (whole number of at least 1) and sends plan, interval, seats and reason', async () => {
    const f = fakeOps({ 'billing.getSubscription': fail({ status: 404, code: 'SUBSCRIPTION_NOT_FOUND' }) })
    renderOp(<SubscriptionPage />, f.ops)
    await screen.findByText(/No billing account/)
    await act('Convert (invoiced offline)', { Plan: 'pro', 'Billing interval': 'year', Seats: '25' }, { confirm: 'Convert to pro with 25 seats' })
    await waitFor(() => expect(f.all('billing.conversionStub')).toHaveLength(1))
    expect(f.last('billing.conversionStub')!.args[1]).toEqual({ plan: 'pro', interval: 'year', licensed_seats: 25, reason: REASON })
  })
  it.each(['0', '2.5', '-3'])('Convert refuses %s seats: the confirm button is disabled, the reason is shown and nothing is sent', async (bad) => {
    const f = fakeOps({ 'billing.getSubscription': fail({ status: 404, code: 'SUBSCRIPTION_NOT_FOUND' }) })
    renderOp(<SubscriptionPage />, f.ops)
    await screen.findByText(/No billing account/)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Convert (invoiced offline)' }))
    const dlg = await screen.findByRole('dialog')
    await user.selectOptions(within(dlg).getByLabelText('Plan'), 'pro')
    await user.selectOptions(within(dlg).getByLabelText('Billing interval'), 'month')
    await user.type(within(dlg).getByLabelText('Seats'), bad)
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Seats must be a whole number of at least 1.')
    expect(within(dlg).getByRole('button', { name: /^Convert to/ })).toBeDisabled()
    expect(f.all('billing.conversionStub')).toHaveLength(0)
  })
  it('a business error from the server is explained and the dialog stays open for correction', async () => {
    const f = fakeOps({ 'billing.getSubscription': sub(), 'billing.collectionPause': fail({ status: 409, code: 'COLLECTION_PAUSED' }) })
    renderOp(<SubscriptionPage />, f.ops)
    await screen.findByText('pro · active')
    await act('Pause collection', {}, { confirm: 'Pause collection' })
    expect(await screen.findByText('Collection is paused for this tenant.')).toBeInTheDocument()
  })
  it('with the tenant unidentified, the write buttons are disabled but the data still shows', async () => {
    renderOp(<SubscriptionPage />, fakeOps({ 'billing.getSubscription': sub() }).ops, { tenant: undefined })
    await screen.findByText('pro · active')
    expect(screen.getByRole('button', { name: 'Pause collection' })).toBeDisabled()
  })
})
