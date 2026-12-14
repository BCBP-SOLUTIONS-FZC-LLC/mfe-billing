// BuySeatsDialog (F3a) and ScheduleReductionDialog (F3b), LLD §11.5.
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { BuySeatsDialog } from '../../src/tenant/presentation/dialogs/BuySeatsDialog'
import { ScheduleReductionDialog } from '../../src/tenant/presentation/dialogs/ScheduleReductionDialog'
import { startPlatform } from '../fixtures/platform'
import { fail, fakeServices, renderWithServices, subscription, usd } from '../fixtures/services'

afterEach(cleanup)
beforeEach(() => { startPlatform() })
const soon = (s = 600) => new Date(Date.now() + s * 1000).toISOString()
const seatPreview = (add: number, due: number, over: Record<string, unknown> = {}) => ({ previewId: `pv-${add}-${due}`, expiresAt: soon(), seatsBefore: 50, seatsAfter: 50 + add, amountDueNow: usd(due), ...over })

function BuyHost({ initial, licensed = 50, hostedAllowList }: { initial?: number; licensed?: number; hostedAllowList?: readonly string[] }) {
  const [open, setOpen] = useState(true)
  return <BuySeatsDialog open={open} onClose={() => setOpen(false)} licensed={licensed} {...(initial !== undefined ? { initial } : {})} {...(hostedAllowList ? { hostedAllowList } : {})} />
}
const confirmed = (id = 'sp1', after = 52) => ({ kind: 'confirmed', purchase: { id, kind: 'seats', status: 'confirmed', seatsAfter: after } })

describe('BuySeatsDialog: the quote', () => {
  it('fetches nothing while closed, and a quote for the requested count when open', async () => {
    const f = fakeServices({ 'billing.previewSeats': (n: number) => seatPreview(n, 2300 * n) })
    renderWithServices(<BuySeatsDialog open={false} onClose={() => undefined} licensed={50} />, f.services)
    await new Promise((r) => setTimeout(r, 50))
    expect(f.all('billing.previewSeats')).toHaveLength(0)
    cleanup()
    const g = fakeServices({ 'billing.previewSeats': (n: number) => seatPreview(n, 2300 * n) })
    renderWithServices(<BuyHost initial={3} />, g.services)
    expect(await screen.findByRole('button', { name: 'Pay $69.00' })).toBeInTheDocument()
    expect(g.last('billing.previewSeats')?.args).toEqual([3])
    expect(screen.getByText('50 seats now, 53 after this purchase.')).toBeInTheDocument()
  })
  it.each([[0, 1], [-4, 1], [5000, 1000], [2.9, 2]])('a requested count of %s is clamped to %s before any quote is asked for', async (asked, sent) => {
    const f = fakeServices({ 'billing.previewSeats': (n: number) => seatPreview(n, 100 * n) })
    renderWithServices(<BuyHost initial={asked} />, f.services)
    await waitFor(() => expect(f.all('billing.previewSeats').length).toBeGreaterThan(0))
    expect(f.all('billing.previewSeats').every((c) => c.args[0] === sent)).toBe(true)
  })
  it('never offers more than 100000 seats in total', async () => {
    const f = fakeServices({ 'billing.previewSeats': (n: number) => seatPreview(n, 100 * n) })
    renderWithServices(<BuyHost initial={1000} licensed={99_500} />, f.services)
    await waitFor(() => expect(f.all('billing.previewSeats').length).toBeGreaterThan(0))
    expect(f.last('billing.previewSeats')?.args[0]).toBe(500)
  })
  it('changing the count asks for a new quote for that count', async () => {
    const f = fakeServices({ 'billing.previewSeats': (n: number) => seatPreview(n, 2300 * n) })
    renderWithServices(<BuyHost initial={1} />, f.services)
    await screen.findByRole('button', { name: 'Pay $23.00' })
    fireEvent.change(screen.getByLabelText('How many seats?'), { target: { value: '4' } })
    expect(await screen.findByRole('button', { name: 'Pay $92.00' })).toBeInTheDocument()
    expect(f.last('billing.previewSeats')?.args).toEqual([4])
  })
  it('shows the deferred amount only when there is one, and the next renewal when the server gave it', async () => {
    const f = fakeServices({ 'billing.previewSeats': seatPreview(1, 2300, { deferredAmount: usd(1500), nextRenewalAmount: usd(10000) }) })
    renderWithServices(<BuyHost initial={1} />, f.services)
    expect(await screen.findByText('$15.00 will be added to your next invoice.')).toBeInTheDocument()
    expect(screen.getByText('$100.00')).toBeInTheDocument()
    cleanup()
    renderWithServices(<BuyHost initial={1} />, fakeServices({ 'billing.previewSeats': seatPreview(1, 2300, { deferredAmount: usd(0) }) }).services)
    await screen.findByRole('button', { name: 'Pay $23.00' })
    expect(screen.queryByText(/next invoice/)).toBeNull()
    expect(screen.queryByText('Next renewal:')).toBeNull()
  })
  it('a failed quote shows the message with "Try again", which asks again', async () => {
    let n = 0
    const f = fakeServices({ 'billing.previewSeats': () => (++n === 1 ? fail({ status: 503, code: 'DB_UNAVAILABLE' }) : seatPreview(1, 2300)) })
    renderWithServices(<BuyHost initial={1} />, f.services)
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: 'Pay $23.00' })).toBeInTheDocument()
  })
})

describe('BuySeatsDialog: paying', () => {
  it('sends the count, the preview id and one key, then follows the purchase (never a second pay control)', async () => {
    const f = fakeServices({ 'billing.previewSeats': seatPreview(2, 4600), 'billing.buySeats': confirmed('sp1', 52) })
    renderWithServices(<BuyHost initial={2} />, f.services)
    await userEvent.click(await screen.findByRole('button', { name: 'Pay $46.00' }))
    const tracker = await screen.findByTestId('purchase-tracker')
    expect(tracker).toHaveAttribute('data-state', 'paid_activating')
    const [input, key] = f.last('billing.buySeats')!.args as [Record<string, unknown>, string]
    expect(input).toEqual({ add: 2, previewId: 'pv-2-4600' })
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull()
  })
  it('after an unknown outcome, Pay again resends with the SAME key and the same preview', async () => {
    let n = 0
    const f = fakeServices({ 'billing.previewSeats': seatPreview(1, 2300), 'billing.buySeats': () => (++n === 1 ? fail({ status: 0, code: 'REQUEST_TIMEOUT' }) : confirmed()) })
    renderWithServices(<BuyHost initial={1} />, f.services)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    expect(await screen.findByText(/could not confirm whether this went through/i)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/nothing was charged/i)
    expect(f.all('billing.buySeats')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Pay $23.00' }))
    await screen.findByTestId('purchase-tracker')
    const [a, b] = f.all('billing.buySeats')
    expect(b!.args[1]).toBe(a!.args[1])
    expect(b!.args[0]).toEqual(a!.args[0])
  })
  it('a stale quote is replaced and the changed amount announced; the next Pay uses a new key and the new preview', async () => {
    let q = 0
    const f = fakeServices({
      'billing.previewSeats': () => (q++ === 0 ? seatPreview(1, 2300, { previewId: 'old' }) : seatPreview(1, 2500, { previewId: 'new' })),
      'billing.buySeats': () => (f.all('billing.buySeats').length === 1 ? fail({ status: 409, code: 'PREVIEW_STALE' }) : confirmed()),
    })
    renderWithServices(<BuyHost initial={1} />, f.services)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    await user.click(await screen.findByRole('button', { name: 'Get a new quote' }))
    expect(await screen.findByRole('button', { name: 'Pay $25.00' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('$25.00')
    expect(f.all('billing.buySeats')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Pay $25.00' }))
    await screen.findByTestId('purchase-tracker')
    const [a, b] = f.all('billing.buySeats')
    expect((b!.args[0] as { previewId: string }).previewId).toBe('new')
    expect(b!.args[1]).not.toBe(a!.args[1])
  })
  it('SEAT_PURCHASE_IN_PROGRESS follows the purchase that is already open instead of starting another', async () => {
    const f = fakeServices({
      'billing.previewSeats': seatPreview(1, 2300),
      'billing.buySeats': fail({ status: 409, code: 'SEAT_PURCHASE_IN_PROGRESS', ext: { purchase_id: 'open-7' } }),
      'billing.getSeatPurchase': { id: 'open-7', kind: 'seats', status: 'pending_payment' },
    })
    renderWithServices(<BuyHost initial={1} />, f.services)
    await userEvent.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    expect(await screen.findByTestId('purchase-tracker')).toHaveAttribute('data-state', 'processing')
    expect(screen.queryByTestId('problem-panel')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull()
  })
  it('another refusal shows the mapped message and keeps the Pay button for a deliberate retry', async () => {
    const f = fakeServices({ 'billing.previewSeats': seatPreview(1, 2300), 'billing.buySeats': fail({ status: 409, code: 'SUBSCRIPTION_NOT_ACTIVE' }) })
    renderWithServices(<BuyHost initial={1} />, f.services)
    await userEvent.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    expect(await screen.findByText("Your subscription isn't active.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pay $23.00' })).toBeEnabled()
  })
})

function ReduceHost({ sub }: { sub: ReturnType<typeof subscription> }) {
  const [open, setOpen] = useState(true)
  return <ScheduleReductionDialog open={open} onClose={() => setOpen(false)} sub={sub} />
}

describe('ScheduleReductionDialog', () => {
  it('starts one seat below the current count and explains it takes effect at renewal, removing no one', () => {
    renderWithServices(<ReduceHost sub={subscription({ licensedSeats: 50 })} />, fakeServices().services)
    expect(screen.getByLabelText('Seats after renewal')).toHaveValue(49)
    expect(screen.getByText(/^Takes effect at your next renewal on /)).toBeInTheDocument()
    expect(screen.getByText(/No one is removed\./)).toBeInTheDocument()
  })
  it.each(['50', '51', '0', '-2'])('a target of %s is refused: the reason shows and Schedule is disabled', (v) => {
    const f = fakeServices()
    renderWithServices(<ReduceHost sub={subscription({ licensedSeats: 50 })} />, f.services)
    fireEvent.change(screen.getByLabelText('Seats after renewal'), { target: { value: v } })
    expect(screen.getByText('Choose fewer seats than you have now.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Schedule reduction' })).toBeDisabled()
    expect(f.all('billing.scheduleReduction')).toHaveLength(0)
  })
  it('a one-seat subscription can never be reduced', () => {
    renderWithServices(<ReduceHost sub={subscription({ licensedSeats: 1 })} />, fakeServices().services)
    expect(screen.getByRole('button', { name: 'Schedule reduction' })).toBeDisabled()
  })
  it('sends the target and one key, then says what is scheduled and how many seats are in use now', async () => {
    const f = fakeServices({ 'billing.scheduleReduction': { id: 'sr1', targetSeats: 40, effectiveAt: '2027-01-01T00:00:00Z', seatsInUse: 43 } })
    renderWithServices(<ReduceHost sub={subscription({ licensedSeats: 50 })} />, f.services)
    fireEvent.change(screen.getByLabelText('Seats after renewal'), { target: { value: '40' } })
    await userEvent.click(screen.getByRole('button', { name: 'Schedule reduction' }))
    expect(await screen.findByText(/^Reducing to 40 seats on /)).toBeInTheDocument()
    expect(screen.getByText('43 seats are in use now.')).toBeInTheDocument()
    const [target, key] = f.last('billing.scheduleReduction')!.args as [number, string]
    expect(target).toBe(40)
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
  })
  it('omits the in-use line when the server did not say (null)', async () => {
    const f = fakeServices({ 'billing.scheduleReduction': { targetSeats: 40, effectiveAt: '2027-01-01T00:00:00Z', seatsInUse: null } })
    renderWithServices(<ReduceHost sub={subscription({ licensedSeats: 50 })} />, f.services)
    await userEvent.click(screen.getByRole('button', { name: 'Schedule reduction' }))
    await screen.findByText(/^Reducing to 40 seats on /)
    expect(screen.queryByText(/in use now/)).toBeNull()
  })
  it('a retry of the same target reuses the key; a different target uses a new one', async () => {
    let n = 0
    const f = fakeServices({ 'billing.scheduleReduction': () => (++n < 3 ? fail({ status: 0, code: 'REQUEST_TIMEOUT' }) : { targetSeats: 30 }) })
    renderWithServices(<ReduceHost sub={subscription({ licensedSeats: 50 })} />, f.services)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Schedule reduction' }))
    await screen.findByTestId('problem-panel')
    await user.click(screen.getByRole('button', { name: 'Schedule reduction' }))
    await waitFor(() => expect(f.all('billing.scheduleReduction')).toHaveLength(2))
    fireEvent.change(screen.getByLabelText('Seats after renewal'), { target: { value: '30' } })
    await user.click(screen.getByRole('button', { name: 'Schedule reduction' }))
    await waitFor(() => expect(f.all('billing.scheduleReduction')).toHaveLength(3))
    const [a, b, c] = f.all('billing.scheduleReduction').map((x) => x.args[1])
    expect(b).toBe(a)
    expect(c).not.toBe(a)
  })
  it('a refusal is explained with the number of people in the workspace', async () => {
    const f = fakeServices({ 'billing.scheduleReduction': fail({ status: 422, code: 'SEATS_BELOW_IN_USE', ext: { seats_in_use: 44 } }) })
    renderWithServices(<ReduceHost sub={subscription({ licensedSeats: 50 })} />, f.services)
    await userEvent.click(screen.getByRole('button', { name: 'Schedule reduction' }))
    expect(await screen.findByText(/44 people/)).toBeInTheDocument()
  })
})
