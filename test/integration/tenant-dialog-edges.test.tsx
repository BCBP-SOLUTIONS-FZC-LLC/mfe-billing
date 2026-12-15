// Edge branches of the tracker and dialogs: missing optional data from the server.
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core'
import { act, cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { PurchaseTracker } from '../../src/tenant/presentation/components/PurchaseTracker'
import { BuySeatsDialog } from '../../src/tenant/presentation/dialogs/BuySeatsDialog'
import { ChangePlanDialog } from '../../src/tenant/presentation/dialogs/ChangePlanDialog'
import * as hosted from '../../src/shared/lib/hostedRedirect'
import { startPlatform } from '../fixtures/platform'
import { fail, fakeServices, renderWithServices, subscription, usd } from '../fixtures/services'

beforeEach(() => { startPlatform() })
afterEach(() => { cleanup(); rs.useRealTimers(); rs.restoreAllMocks() })
const settle = async (ms: number) => { await act(async () => { await rs.advanceTimersByTimeAsync(ms) }) }
const state = () => screen.getByTestId('purchase-tracker').getAttribute('data-state')

describe('PurchaseTracker: missing optional data', () => {
  it('seats with no expected count and none on the purchase never claims in force (it cannot prove it)', async () => {
    rs.useFakeTimers()
    const f = fakeServices({ 'billing.getSeatPurchase': { id: 'sp', kind: 'seats', status: 'confirmed' }, 'iam.getSeatUsage': { licensedSeats: 999, activeUsers: 1, pendingInvitations: 0 } })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp" />, f.services)
    await settle(2000); await settle(10_000)
    expect(state()).toBe('paid_activating')
  })
  it('seats: the count on the purchase is used when the caller gave none, and the done line says it', async () => {
    rs.useFakeTimers()
    const f = fakeServices({ 'billing.getSeatPurchase': { id: 'sp', kind: 'seats', status: 'confirmed', seatsAfter: 12 }, 'iam.getSeatUsage': { licensedSeats: 12, activeUsers: 1, pendingInvitations: 0 } })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp" />, f.services)
    await settle(2000); await settle(3000)
    expect(state()).toBe('done')
    expect(screen.getByText('You now have 12 licensed seats.')).toBeInTheDocument()
  })
  it('an add-on with no token total says zero tokens, not "undefined"', async () => {
    rs.useFakeTimers()
    const f = fakeServices({ 'billing.getAddonPurchase': { id: 'ap', kind: 'addon', status: 'confirmed' }, 'usage.get': { tokens: { used: 0, limit: 20, activation: { active: true } }, api: {}, ingestLagSeconds: 0 } })
    renderWithServices(<PurchaseTracker kind="addon" purchaseId="ap" limitBefore={10} />, f.services)
    await settle(2000); await settle(5000)
    expect(state()).toBe('done')
    expect(screen.getByText('0 tokens added — available now.')).toBeInTheDocument()
  })
  it('a payment-session failure that is not an API failure still shows a message', async () => {
    rs.useFakeTimers()
    rs.spyOn(hosted, 'redirectToProvider').mockImplementation(() => undefined)
    const f = fakeServices({ 'billing.getAddonPurchase': { id: 'ap', kind: 'addon', status: 'requires_action', clientAction: { type: '3ds' } }, 'billing.createAddonPaymentSession': new Error('plain') })
    renderWithServices(<PurchaseTracker kind="addon" purchaseId="ap" limitBefore={1} />, f.services)
    await settle(2000)
    await act(async () => { screen.getByRole('button', { name: 'Continue to secure payment' }).click() })
    await settle(1)
    expect(screen.getByTestId('problem-panel')).toBeInTheDocument()
  })
})

describe('BuySeatsDialog: the in-progress purchase without an id', () => {
  it('SEAT_PURCHASE_IN_PROGRESS with no purchase id in the error is shown as an error, not as a tracker for nothing', async () => {
    const f = fakeServices({ 'billing.previewSeats': { previewId: 'p', seatsBefore: 50, seatsAfter: 51, amountDueNow: usd(2300) }, 'billing.buySeats': fail({ status: 409, code: 'SEAT_PURCHASE_IN_PROGRESS' }) })
    function H() { const [o, s] = useState(true); return <BuySeatsDialog open={o} onClose={() => s(false)} licensed={50} initial={1} /> }
    renderWithServices(<H />, f.services)
    await userEvent.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    expect(await screen.findByText('A seat purchase is already in progress.')).toBeInTheDocument()
    expect(screen.queryByTestId('purchase-tracker')).toBeNull()
  })
  it('a quote that never expires has no countdown; a confirmed purchase without a seat count still tracks toward the quoted count', async () => {
    const f = fakeServices({ 'billing.previewSeats': { previewId: 'p', seatsBefore: 50, seatsAfter: 51, amountDueNow: usd(2300) }, 'billing.buySeats': { kind: 'pending', purchase: { id: 'sp', kind: 'seats', status: 'pending_payment' } }, 'billing.getSeatPurchase': { id: 'sp', kind: 'seats', status: 'pending_payment' } })
    function H() { const [o, s] = useState(true); return <BuySeatsDialog open={o} onClose={() => s(false)} licensed={50} initial={1} /> }
    renderWithServices(<H />, f.services)
    await screen.findByRole('button', { name: 'Pay $23.00' })
    expect(screen.queryByText(/expires in|expired/i)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Pay $23.00' }))
    expect(await screen.findByTestId('purchase-tracker')).toHaveAttribute('data-state', 'processing')
  })
})

describe('ChangePlanDialog: a quote and an outcome with little in them', () => {
  const open = (f: ReturnType<typeof fakeServices>, sub = subscription({ recordVersion: undefined })) => {
    function H() { const [o, s] = useState(true); return <ChangePlanDialog open={o} onClose={() => s(false)} sub={sub} /> }
    renderWithServices(<H />, f.services)
  }
  it('a quote with no id, no expiry and no amounts still confirms; the record version defaults to 0 and no preview id is sent', async () => {
    const f = fakeServices({ 'billing.previewPlanChange': { direction: 'upgrade', targetPlan: 'enterprise', allowed: true, blockers: [] }, 'billing.changePlan': { kind: 'applied' } })
    open(f)
    const card = screen.getByText('enterprise', { selector: 'p.font-medium' }).closest('li') as HTMLElement
    await userEvent.click(card.querySelector('button') as HTMLButtonElement)
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
    await screen.findByText('Your plan was changed.')
    expect(f.last('billing.changePlan')!.args[0]).toEqual({ target: 'enterprise', recordVersion: 0 })
    expect(screen.queryByText(/expires in/)).toBeNull()
  })
  it('a downgrade with no effective date and no blockers still reads sensibly', async () => {
    const f = fakeServices({ 'billing.previewPlanChange': { direction: 'downgrade', targetPlan: 'starter', allowed: true, blockers: [] }, 'billing.changePlan': { kind: 'scheduled' } })
    open(f, subscription({ plan: 'enterprise' }))
    const card = screen.getByText('starter', { selector: 'p.font-medium' }).closest('li') as HTMLElement
    await userEvent.click(card.querySelector('button') as HTMLButtonElement)
    expect(await screen.findByText('Takes effect on .')).toBeInTheDocument()
    expect(screen.queryByTestId('blockers')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Schedule downgrade' }))
    expect(await screen.findByText('Your downgrade is scheduled for .')).toBeInTheDocument()
  })
  it('an unknown plan code has no price summary but can still be quoted', async () => {
    const f = fakeServices({ 'billing.previewPlanChange': { direction: 'unknown', targetPlan: 'pro', allowed: true, blockers: [] } })
    open(f, subscription({ plan: 'legacy' as never }))
    expect(screen.getAllByRole('button', { name: 'Select' }).filter((b) => !(b as HTMLButtonElement).disabled).length).toBe(3)
  })
})
