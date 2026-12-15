// SeatsPage (F3): usage, breakdown, scheduled reduction, purchase history, and its two dialogs' entry points.
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { SeatsPage } from '../../src/tenant/presentation/pages/SeatsPage'
import { READ_ONLY } from '../fixtures/render'
import { startPlatform } from '../fixtures/platform'
import { fail, fakeServices, renderWithServices, subscription, usd } from '../fixtures/services'

afterEach(cleanup)
beforeEach(() => { startPlatform() })
const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
const page = (f: ReturnType<typeof fakeServices>, route = '/billing/seats') => renderWithServices(<Routes><Route path="/billing/seats" element={<><SeatsPage /><Where /></>} /><Route path="/billing/upgrade" element={<Where />} /></Routes>, f.services, { route })
const sp = (o: Record<string, unknown> = {}) => ({ id: 'sp1', kind: 'seats', status: 'confirmed', seatsAfter: 52, amount: usd(4600), createdAt: '2026-11-02T10:00:00Z', ...o })
const base = (o: Record<string, unknown> = {}) => ({ 'billing.getSubscription': subscription(), 'iam.getSeatUsage': { licensedSeats: 50, activeUsers: 40, pendingInvitations: 3 }, 'billing.listSeatPurchases': { items: [sp()] }, ...o })

describe('SeatsPage: usage', () => {
  it('shows seats in use against the licensed count (active + pending) and the breakdown', async () => {
    page(fakeServices(base()))
    expect(await screen.findByText('40 active users and 3 pending invitations.')).toBeInTheDocument()
    expect(screen.getByText(/Seats are a hard limit/)).toBeInTheDocument()
    expect(screen.getByText('Seats in use')).toBeInTheDocument()
  })
  it('the meter is used (active + pending) of the subscription\'s licensed seats; the subscription wins over the IAM count, and a full workspace is flagged', async () => {
    page(fakeServices(base({ 'billing.getSubscription': subscription({ licensedSeats: 60 }) })))
    expect(await screen.findByTestId('meter-text')).toHaveTextContent('43 of 60')
    cleanup()
    page(fakeServices(base({ 'billing.getSubscription': subscription({ licensedSeats: 43 }) })))
    expect(await screen.findByRole('meter', { name: 'Seats in use' })).toHaveAttribute('aria-valuemax', '43')
    expect(screen.getByText('This limit has been reached.')).toBeInTheDocument()
  })
  it('a trial sees the trial message and Upgrade (only if start_subscription is offered), with no seat controls', async () => {
    page(fakeServices(base({ 'billing.getSubscription': subscription({ status: 'none', trial: true, actions: ['start_subscription'] }) })))
    expect(await screen.findByText('Seats are set by your trial. Upgrade to add seats.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', '/billing/upgrade')
    expect(screen.queryByRole('button', { name: 'Buy seats' })).toBeNull()
    cleanup()
    page(fakeServices(base({ 'billing.getSubscription': subscription({ status: 'none', trial: true, actions: [] }) })))
    await screen.findByText('Seats are set by your trial. Upgrade to add seats.')
    expect(screen.queryByRole('link', { name: 'Upgrade' })).toBeNull()
  })
  it('a failed seat-usage read does not hide the rest of the page', async () => {
    page(fakeServices(base({ 'iam.getSeatUsage': fail({ status: 503, code: 'UPSTREAM_UNAVAILABLE' }) })))
    expect(await screen.findByRole('button', { name: 'Buy seats' })).toBeInTheDocument()
    expect(await screen.findByTestId('problem-panel')).toBeInTheDocument()
  })
})

describe('SeatsPage: actions come only from what the server offers', () => {
  it('shows Buy and Reduce when offered, hides each when not', async () => {
    page(fakeServices(base()))
    expect(await screen.findByRole('button', { name: 'Buy seats' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Reduce seats' })).toBeEnabled()
    cleanup()
    page(fakeServices(base({ 'billing.getSubscription': subscription({ actions: ['buy_seats'] }) })))
    await screen.findByRole('button', { name: 'Buy seats' })
    expect(screen.queryByRole('button', { name: 'Reduce seats' })).toBeNull()
  })
  it('read-only workspaces see them disabled with the reason', async () => {
    startPlatform({ context: READ_ONLY as never })
    page(fakeServices(base()))
    const buy = await screen.findByRole('button', { name: 'Buy seats' })
    expect(buy).toBeDisabled()
    expect(buy).toHaveAttribute('title', 'Your workspace is read-only.')
  })
  it('Buy opens the purchase dialog and asks for a quote', async () => {
    const f = fakeServices(base({ 'billing.previewSeats': { previewId: 'p', seatsBefore: 50, seatsAfter: 51, amountDueNow: usd(2300) } }))
    page(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Buy seats' }))
    expect(await screen.findByRole('button', { name: 'Pay $23.00' })).toBeInTheDocument()
    expect(f.last('billing.previewSeats')?.args).toEqual([1])
  })
  it('Reduce opens the reduction dialog', async () => {
    page(fakeServices(base()))
    await userEvent.click(await screen.findByRole('button', { name: 'Reduce seats' }))
    expect(await screen.findByLabelText('Seats after renewal')).toBeInTheDocument()
  })
})

describe('SeatsPage: ?buy=<n>', () => {
  it('opens the purchase dialog with that count (clamped), and closing it clears the parameter', async () => {
    const f = fakeServices(base({ 'billing.previewSeats': (n: number) => ({ previewId: `p${n}`, seatsBefore: 50, seatsAfter: 50 + n, amountDueNow: usd(2300 * n) }) }))
    page(f, '/billing/seats?buy=3')
    expect(await screen.findByRole('button', { name: 'Pay $69.00' })).toBeInTheDocument()
    expect(f.last('billing.previewSeats')?.args).toEqual([3])
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/billing/seats'))
  })
  it('a nonsense value falls back to one seat; no parameter means no dialog and no quote', async () => {
    const f = fakeServices(base({ 'billing.previewSeats': (n: number) => ({ previewId: `p${n}`, seatsBefore: 50, seatsAfter: 50 + n, amountDueNow: usd(2300 * n) }) }))
    page(f, '/billing/seats?buy=abc')
    await screen.findByRole('button', { name: 'Pay $23.00' })
    cleanup()
    const g = fakeServices(base())
    page(g)
    await screen.findByRole('button', { name: 'Buy seats' })
    expect(g.all('billing.previewSeats')).toHaveLength(0)
  })
})

describe('SeatsPage: a scheduled reduction', () => {
  const reducing = (over: Record<string, unknown> = {}) => subscription({ recordVersion: 9, scheduledReduction: { targetSeats: 40, effectiveAt: '2027-01-01T00:00:00Z' } as never, actions: ['buy_seats', 'schedule_reduction', 'cancel_scheduled_reduction'], ...over })
  it('is announced with its target and date, with a Cancel reduction button', async () => {
    page(fakeServices(base({ 'billing.getSubscription': reducing() })))
    expect(await screen.findByText(/^Reducing to 40 seats on /)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel reduction' })).toBeInTheDocument()
  })
  it('cancelling sends one key; a retry after an unknown outcome reuses it', async () => {
    let n = 0
    const f = fakeServices(base({ 'billing.getSubscription': reducing(), 'billing.cancelReduction': () => (++n === 1 ? fail({ status: 0, code: 'REQUEST_TIMEOUT' }) : {}) }))
    page(f)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Cancel reduction' }))
    await screen.findByTestId('problem-panel')
    await user.click(screen.getByRole('button', { name: 'Cancel reduction' }))
    await waitFor(() => expect(f.all('billing.cancelReduction')).toHaveLength(2))
    const [a, b] = f.all('billing.cancelReduction').map((c) => c.args[0])
    expect(a).toMatch(/^[0-9a-f-]{36}$/)
    expect(b).toBe(a)
  })
  it('read-only: Cancel reduction is disabled with the reason (COM-UX-12)', async () => {
    startPlatform({ context: READ_ONLY as never })
    const f = fakeServices(base({ 'billing.getSubscription': reducing() }))
    page(f)
    const b = await screen.findByRole('button', { name: 'Cancel reduction' })
    expect(b).toBeDisabled()
    expect(b).toHaveAttribute('title', 'Your workspace is read-only.')
    await userEvent.click(b)
    expect(f.all('billing.cancelReduction')).toHaveLength(0)
  })
})

describe('SeatsPage: purchase history', () => {
  it('lists each purchase with its seats, amount and a status word', async () => {
    page(fakeServices(base({ 'billing.listSeatPurchases': { items: [sp(), sp({ id: 'sp2', status: 'failed', seatsAfter: undefined, createdAt: undefined })] } })))
    const rows = await screen.findAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(within(rows[1]!).getByText('Paid')).toBeInTheDocument()
    expect(within(rows[1]!).getByText('52')).toBeInTheDocument()
    expect(within(rows[2]!).getByText('Declined')).toBeInTheDocument()
    expect(within(rows[2]!).getAllByText('—').length).toBeGreaterThanOrEqual(2)
  })
  it('says so when there are none, and pages with the server cursor', async () => {
    page(fakeServices(base({ 'billing.listSeatPurchases': { items: [] } })))
    expect(await screen.findByText('Nothing to show yet.')).toBeInTheDocument()
    cleanup()
    const f = fakeServices(base({ 'billing.listSeatPurchases': (c?: string) => (c ? { items: [sp({ id: 'sp9', seatsAfter: 77 })] } : { items: [sp()], nextCursor: 'c2' }) }))
    page(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await screen.findByText('77')
    expect(f.all('billing.listSeatPurchases').map((c) => c.args[0])).toEqual([undefined, 'c2'])
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })
})
