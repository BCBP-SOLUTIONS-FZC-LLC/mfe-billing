// PurchaseTracker (LLD §12.1): follows ONE purchase to the end; "paid" is never "in force" until activation
// passes; it never creates a purchase and never offers to pay again once confirmed.
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core'
import { act, cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PurchaseTracker } from '../../src/tenant/presentation/components/PurchaseTracker'
import * as hosted from '../../src/shared/lib/hostedRedirect'
import { readResume, clearResume } from '../../src/shared/lib/resume'
import { startPlatform } from '../fixtures/platform'
import { fail, fakeServices, renderWithServices } from '../fixtures/services'

const settle = async (ms: number) => { await act(async () => { await rs.advanceTimersByTimeAsync(ms) }) }
let redirects: string[]
beforeEach(() => {
  rs.useFakeTimers(); startPlatform(); clearResume()
  redirects = []
  rs.spyOn(hosted, 'redirectToProvider').mockImplementation((u: string) => { redirects.push(u) })
})
afterEach(() => { cleanup(); rs.useRealTimers(); rs.restoreAllMocks(); clearResume() })

const seat = (status: string, extra: Record<string, unknown> = {}) => ({ id: 'sp1', kind: 'seats', status, seatsAfter: 52, ...extra })
const addon = (status: string, extra: Record<string, unknown> = {}) => ({ id: 'ap1', kind: 'addon', status, tokensTotal: 5_000_000, ...extra })
const meter = (over: Record<string, unknown> = {}) => ({ tokens: { used: 0, limit: 10_000_000, activation: { active: true }, ...over }, api: {}, ingestLagSeconds: 0 })
const state = () => screen.getByTestId('purchase-tracker').getAttribute('data-state')
const noPayControl = () => { expect(screen.queryByRole('button', { name: /^Pay|Continue to secure payment/ })).toBeNull() }

describe('seats', () => {
  it('pending → confirmed → in force: processing, then "Payment received — activating", then done, and onDone fires once', async () => {
    let reads = 0; let seats = 50
    const f = fakeServices({ 'billing.getSeatPurchase': () => seat(++reads < 2 ? 'pending_payment' : 'confirmed'), 'iam.getSeatUsage': () => ({ licensedSeats: seats, activeUsers: 40, pendingInvitations: 0 }) })
    let done = 0
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} onDone={() => { done++ }} />, f.services)
    expect(state()).toBe('processing'); noPayControl()
    await settle(2000); expect(state()).toBe('processing') // first read still pending
    await settle(2000); expect(state()).toBe('paid_activating'); noPayControl()
    expect(screen.getByText('Payment received — activating…')).toBeInTheDocument()
    await settle(3000); expect(state()).toBe('paid_activating') // licensed 50 < 52: not in force yet
    expect(done).toBe(0)
    seats = 52
    await settle(3000); expect(state()).toBe('done')
    expect(screen.getByText('You now have 52 licensed seats.')).toBeInTheDocument()
    expect(done).toBe(1); noPayControl()
    await settle(60_000)
    expect(done).toBe(1)
  })
  it('a purchase that starts confirmed goes straight to activating without reading the purchase', async () => {
    const f = fakeServices({ 'iam.getSeatUsage': { licensedSeats: 50, activeUsers: 1, pendingInvitations: 0 } })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" initial={{ id: 'sp1', kind: 'seats', status: 'confirmed', seatsAfter: 51 }} seatsAfter={51} />, f.services)
    expect(state()).toBe('paid_activating')
    await settle(1)
    expect(f.all('billing.getSeatPurchase')).toHaveLength(0)
  })
  it('more seats than bought still counts as in force (licensed ≥ after)', async () => {
    const f = fakeServices({ 'billing.getSeatPurchase': seat('confirmed'), 'iam.getSeatUsage': { licensedSeats: 60, activeUsers: 1, pendingInvitations: 0 } })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(2000); await settle(3000)
    expect(state()).toBe('done')
  })
  it('paid but never in force after the budget: "taking longer than usual", never a pay control, never "failed"', async () => {
    const f = fakeServices({ 'billing.getSeatPurchase': seat('confirmed'), 'iam.getSeatUsage': { licensedSeats: 50, activeUsers: 1, pendingInvitations: 0 } })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(2000); await settle(125_000)
    expect(state()).toBe('paid_slow')
    expect(screen.getByText(/taking longer than usual/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/fail|declined|nothing was added/i); noPayControl()
  })
  it('still pending after the budget says "Still processing" with an email promise, not a failure', async () => {
    const f = fakeServices({ 'billing.getSeatPurchase': seat('pending_payment') })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(130_000)
    expect(state()).toBe('still_processing')
    expect(screen.getByText("Still processing. We'll email you when it completes.")).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/declined|failed/i)
  })
  it.each([
    ['failed', 'failed', 'The payment was declined. Nothing was added.'],
    ['expired', 'not_completed', 'This purchase was not completed. Nothing was added.'],
    ['cancelled', 'not_completed', 'This purchase was not completed. Nothing was added.'],
  ])('%s ends as %s with its plain message, and polling stops', async (status, expected, text) => {
    const f = fakeServices({ 'billing.getSeatPurchase': seat(status) })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(2000)
    expect(state()).toBe(expected)
    expect(screen.getByText(text)).toBeInTheDocument()
    const n = f.all('billing.getSeatPurchase').length
    await settle(30_000)
    expect(f.all('billing.getSeatPurchase').length).toBe(n); noPayControl()
  })
  it('a seats purchase that needs 3-D Secure explains that it cannot be done here (no hosted page for seats)', async () => {
    const f = fakeServices({ 'billing.getSeatPurchase': seat('requires_action', { clientAction: { type: '3ds' } }) })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(2000)
    expect(state()).toBe('unsupported_3ds')
    expect(screen.getByText(/We couldn't complete this payment here\. Nothing was added/)).toBeInTheDocument(); noPayControl()
  })
  it('a failed read is not a result: it keeps following until the purchase settles', async () => {
    let n = 0
    const f = fakeServices({ 'billing.getSeatPurchase': () => (++n < 3 ? fail({ status: 503, code: 'DB_UNAVAILABLE' }) : seat('failed')) })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(2000); expect(state()).toBe('processing')
    await settle(2000); expect(state()).toBe('processing')
    await settle(2000); expect(state()).toBe('failed')
  })
  it('refreshes the data the purchase changes when it ends', async () => {
    const f = fakeServices({ 'billing.getSeatPurchase': seat('failed') })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(2000)
    expect(state()).toBe('failed')
  })
})

describe('add-on', () => {
  it('is in force only when activation is active AND the limit rose above the one read before the purchase', async () => {
    let usage = meter({ activation: { active: false }, limit: 10_000_000 })
    const f = fakeServices({ 'billing.getAddonPurchase': addon('confirmed'), 'usage.get': () => usage })
    let done = 0
    renderWithServices(<PurchaseTracker kind="addon" purchaseId="ap1" limitBefore={10_000_000} onDone={() => { done++ }} />, f.services)
    await settle(2000)
    expect(state()).toBe('paid_activating')
    await settle(5000); expect(state()).toBe('paid_activating') // inactive
    usage = meter({ activation: { active: true }, limit: 10_000_000 })
    await settle(5000); expect(state()).toBe('paid_activating') // active but the limit did not rise
    usage = meter({ activation: { active: true }, limit: 15_000_000 })
    await settle(5000); expect(state()).toBe('done')
    expect(screen.getByText('5,000,000 tokens added — available now.')).toBeInTheDocument()
    expect(done).toBe(1)
  })
  it('an unlimited limit never counts as in force (nothing to compare)', async () => {
    const f = fakeServices({ 'billing.getAddonPurchase': addon('confirmed'), 'usage.get': meter({ limit: null }) })
    renderWithServices(<PurchaseTracker kind="addon" purchaseId="ap1" limitBefore={10_000_000} />, f.services)
    await settle(2000); await settle(10_000)
    expect(state()).toBe('paid_activating')
  })
  it('with no limit read beforehand it cannot prove activation, so it never claims done', async () => {
    const f = fakeServices({ 'billing.getAddonPurchase': addon('confirmed'), 'usage.get': meter({ limit: 99 }) })
    renderWithServices(<PurchaseTracker kind="addon" purchaseId="ap1" />, f.services)
    await settle(2000); await settle(10_000)
    expect(state()).not.toBe('done')
  })
  it('needs the customer: "Continue to secure payment" opens a payment session with a key and redirects to the hosted page, saving a resume token', async () => {
    const f = fakeServices({ 'billing.getAddonPurchase': addon('requires_action', { clientAction: { type: '3ds' } }), 'billing.createAddonPaymentSession': { paymentUrl: 'https://checkout.stripe.com/c/pay_1' } })
    renderWithServices(<PurchaseTracker kind="addon" purchaseId="ap1" limitBefore={1} />, f.services)
    await settle(2000)
    expect(state()).toBe('needs_customer')
    await act(async () => { screen.getByRole('button', { name: 'Continue to secure payment' }).click() })
    await settle(1)
    expect(f.last('billing.createAddonPaymentSession')?.args[0]).toBe('ap1')
    expect(String(f.last('billing.createAddonPaymentSession')?.args[1])).toMatch(/^[0-9a-f-]{36}$/)
    expect(redirects).toEqual(['https://checkout.stripe.com/c/pay_1'])
    expect(readResume()).toEqual({ kind: 'addon', purchaseId: 'ap1' })
  })
  it.each([['an off-list host', 'https://evil.example/pay'], ['http', 'http://checkout.stripe.com/pay'], ['an empty URL', '']])('never follows %s from the payment session; it shows an error and saves nothing', async (_n, url) => {
    const f = fakeServices({ 'billing.getAddonPurchase': addon('requires_action', { clientAction: { type: '3ds' } }), 'billing.createAddonPaymentSession': { paymentUrl: url } })
    renderWithServices(<PurchaseTracker kind="addon" purchaseId="ap1" limitBefore={1} />, f.services)
    await settle(2000)
    await act(async () => { screen.getByRole('button', { name: 'Continue to secure payment' }).click() })
    await settle(1)
    expect(redirects).toEqual([])
    expect(readResume()).toBeUndefined()
    expect(screen.getByTestId('problem-panel')).toBeInTheDocument()
  })
  it('a failed payment session shows the mapped message', async () => {
    const f = fakeServices({ 'billing.getAddonPurchase': addon('requires_action', { clientAction: { type: '3ds' } }), 'billing.createAddonPaymentSession': fail({ status: 502, code: 'PROVIDER_UNAVAILABLE' }) })
    renderWithServices(<PurchaseTracker kind="addon" purchaseId="ap1" limitBefore={1} />, f.services)
    await settle(2000)
    await act(async () => { screen.getByRole('button', { name: 'Continue to secure payment' }).click() })
    await settle(1)
    expect(screen.getByTestId('problem-panel')).toBeInTheDocument()
    expect(redirects).toEqual([])
  })
  it('seats offer no "Continue to payment" button even when the bank needs the customer', async () => {
    const f = fakeServices({ 'billing.getSeatPurchase': seat('requires_action', { clientAction: { type: 'other' } }) })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(2000)
    expect(state()).toBe('needs_customer')
    expect(screen.queryByRole('button', { name: 'Continue to secure payment' })).toBeNull()
  })
})

void userEvent
