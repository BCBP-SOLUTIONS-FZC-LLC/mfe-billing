// StartSubscriptionPage (F1b, LLD §11.3): server-offered only, never a client-side price, a hosted
// redirect only to an allow-listed https URL, and one Idempotency-Key per intent.
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StartSubscriptionPage } from '../../src/tenant/presentation/pages/StartSubscriptionPage'
import * as hosted from '../../src/shared/lib/hostedRedirect'
import { json, mockApi, mockProblem, READ_ONLY, renderTenant, startPlatform } from '../fixtures/render'

const T = '/v1/tenants/:id'
const trialSub = { status: 'none', trial: true, actions_available: ['start_subscription'] }
const seatUsage = { licensed_seats: 0, active_users: 8, pending_invitations: 2 }

interface Seen { body: unknown }
function mockCheckout(respond: () => Response, sub: Record<string, unknown> = trialSub) {
  const seen: Seen[] = []
  mockApi({
    [`GET ${T}/subscription`]: () => json(sub),
    [`GET ${T}/seat-usage`]: () => json(seatUsage),
    [`POST ${T}/subscription/checkout`]: (req: Request) => { seen.push({ body: undefined }); void req; return respond() },
  })
  return seen
}
const ok = (url: string) => () => json({ checkout_url: url, expires_at: '2026-12-14T10:00:00Z', price: { amount_minor: 69_00, currency: 'USD' } }, 201)

let redirects: string[]
beforeEach(() => {
  startPlatform()
  redirects = []
  rs.spyOn(hosted, 'redirectToProvider').mockImplementation((u: string) => { redirects.push(u) })
})
afterEach(() => { cleanup(); rs.restoreAllMocks() })

describe('StartSubscriptionPage', () => {
  it('says an upgrade is not available when the server did not offer start_subscription', async () => {
    mockCheckout(ok('https://checkout.stripe.com/c/1'), { status: 'active', plan: 'pro', actions_available: ['change_plan'] })
    renderTenant(<StartSubscriptionPage />)
    expect(await screen.findByText("An upgrade isn't available for this workspace.")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
  })
  it('starts at the number of people already in the workspace and never lets the count go below it', async () => {
    mockCheckout(ok('https://checkout.stripe.com/c/1'))
    renderTenant(<StartSubscriptionPage />)
    const seats = await screen.findByLabelText('Seats')
    await waitFor(() => expect(seats).toHaveValue(10)) // 8 active + 2 pending
    expect(screen.getByText('At least 10: the people already in your workspace.')).toBeInTheDocument()
    expect(seats).toHaveAttribute('min', '10')
  })
  it('Continue shows the SERVER price, then Pay redirects to the hosted page (and only after the click)', async () => {
    mockCheckout(ok('https://checkout.stripe.com/c/pay_1'))
    renderTenant(<StartSubscriptionPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    expect(await screen.findByText(/\$69\.00/)).toBeInTheDocument()
    expect(redirects).toEqual([]) // nothing leaves the app before the user clicks Pay
    await userEvent.click(screen.getByRole('button', { name: 'Pay with Stripe' }))
    expect(redirects).toEqual(['https://checkout.stripe.com/c/pay_1'])
  })
  it.each([
    ['http (not https)', 'http://checkout.stripe.com/c/1'],
    ['a host that is not allow-listed', 'https://evil.example/c/1'],
    ['a lookalike host', 'https://checkout.stripe.com.evil.example/c/1'],
    ['userinfo that hides the real host', 'https://checkout.stripe.com@evil.example/c/1'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['an empty URL', ''],
  ])('never offers to pay when the server sends %s', async (_n, url) => {
    mockCheckout(ok(url))
    renderTenant(<StartSubscriptionPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled())
    expect(screen.queryByRole('button', { name: 'Pay with Stripe' })).toBeNull()
    expect(redirects).toEqual([])
  })
  it('honours the allow-list from the runtime config', async () => {
    mockCheckout(ok('https://pay.example.test/c/1'))
    renderTenant(<StartSubscriptionPage hostedAllowList={['pay.example.test']} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Pay with Stripe' }))
    expect(redirects).toEqual(['https://pay.example.test/c/1'])
  })
  it('changing the plan, interval or seats withdraws a checkout that was ready to pay', async () => {
    mockCheckout(ok('https://checkout.stripe.com/c/1'))
    renderTenant(<StartSubscriptionPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('button', { name: 'Pay with Stripe' })).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Annual'))
    expect(screen.queryByRole('button', { name: 'Pay with Stripe' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument()
  })
  it('sends the plan, interval and the seat count the user chose in the request body', async () => {
    let body: unknown
    mockApi({
      [`GET ${T}/subscription`]: () => json(trialSub), [`GET ${T}/seat-usage`]: () => json(seatUsage),
      [`POST ${T}/subscription/checkout`]: (req: Request) => { void req.clone().json().then((b) => { body = b }); return ok('https://checkout.stripe.com/c/1')() },
    })
    renderTenant(<StartSubscriptionPage />)
    await userEvent.selectOptions(await screen.findByLabelText('Plan'), 'enterprise')
    await userEvent.click(screen.getByLabelText('Annual'))
    const seats = screen.getByLabelText('Seats')
    fireEvent.change(seats, { target: { value: '25' } })
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: 'Pay with Stripe' })
    await waitFor(() => expect(body).toEqual({ plan: 'enterprise', interval: 'year', licensed_seats: 25 }))
  })
  it('a seat count below the people already in the workspace is raised to the minimum before it is sent', async () => {
    let body: unknown
    mockApi({
      [`GET ${T}/subscription`]: () => json(trialSub), [`GET ${T}/seat-usage`]: () => json(seatUsage),
      [`POST ${T}/subscription/checkout`]: (req: Request) => { void req.clone().json().then((b) => { body = b }); return ok('https://checkout.stripe.com/c/1')() },
    })
    renderTenant(<StartSubscriptionPage />)
    const seats = await screen.findByLabelText('Seats')
    await userEvent.clear(seats)
    await userEvent.type(seats, '3')
    await userEvent.click(screen.getByRole('button', { name: 'Continue' })) // the click blurs the field first
    await waitFor(() => expect(body).toMatchObject({ licensed_seats: 10 }))
  })
  it('the Seats field can be cleared and retyped (typing 25 gives 25, not 1025), and snaps up to the minimum when the user leaves it', async () => {
    mockApi({ [`GET ${T}/subscription`]: () => json(trialSub), [`GET ${T}/seat-usage`]: () => json(seatUsage) })
    renderTenant(<StartSubscriptionPage />)
    const seats = (await screen.findByLabelText('Seats')) as HTMLInputElement
    await userEvent.clear(seats)
    await userEvent.type(seats, '25')
    expect(seats.value).toBe('25')
    await userEvent.clear(seats)
    await userEvent.type(seats, '3')
    await userEvent.tab()
    expect(seats.value).toBe('10')
  })
  it('SUBSCRIPTION_ALREADY_EXISTS is a calm status, not an error panel', async () => {
    mockCheckout(() => mockProblem('billing/conflict' as never, { status: 409, errorCode: 'SUBSCRIPTION_ALREADY_EXISTS' } as never))
    renderTenant(<StartSubscriptionPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('A subscription already exists. Checking its status…')).toBeInTheDocument()
    expect(screen.queryByTestId('problem-panel')).toBeNull()
  })
  it('any other failure shows the mapped panel and never the server text', async () => {
    mockCheckout(() => mockProblem('platform/unavailable' as never, { status: 503, errorCode: 'PROVIDER_UNAVAILABLE', detail: 'stripe: card_xyz leaked' } as never))
    renderTenant(<StartSubscriptionPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    const panel = await screen.findByTestId('problem-panel')
    expect(panel.textContent).not.toMatch(/stripe: card_xyz|leaked/)
    expect(screen.queryByRole('button', { name: 'Pay with Stripe' })).toBeNull()
  })
  it('an admin who was not offered the action sees no form (the server decides, not the role)', async () => {
    startPlatform({ context: READ_ONLY })
    mockCheckout(ok('https://checkout.stripe.com/c/1'), { status: 'none', trial: true, actions_available: [] })
    renderTenant(<StartSubscriptionPage />)
    expect(await screen.findByText("An upgrade isn't available for this workspace.")).toBeInTheDocument()
  })
})
