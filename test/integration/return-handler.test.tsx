// ReturnHandler (F7, LLD §12.3): the return value is read once from a closed enum, shown as a state,
// cleared from the URL, and "paid" is never announced as "in force" before activation passes.
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core'
import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { NsProvider } from '../../src/shared/lib/i18n'
import { TenantProviders } from '../../src/tenant/app/providers/TenantProviders'
import { ReturnHandler, parseReturn } from '../../src/tenant/presentation/components/ReturnHandler'
import { saveResume, clearResume } from '../../src/shared/lib/resume'
import { json, mockApi, startPlatform } from '../fixtures/render'
import { platformNow } from '../fixtures/platform'

const T = '/v1/tenants/:id'
const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }

function mount(search: string, onConverted?: () => void) {
  const platform = platformNow()
  return render(
    <MemoryRouter initialEntries={[`/billing/invoices${search}`]}>
      <platform.Wrapper>
        <NsProvider ns="billing"><TenantProviders><ReturnHandler {...(onConverted ? { onConverted } : {})} /><Where /></TenantProviders></NsProvider>
      </platform.Wrapper>
    </MemoryRouter>,
  )
}
const settle = async (ms: number) => { await act(async () => { await rs.advanceTimersByTimeAsync(ms) }) }

beforeEach(() => { rs.useFakeTimers(); startPlatform(); clearResume() })
afterEach(() => { cleanup(); rs.useRealTimers(); clearResume() })

describe('parseReturn (closed enum)', () => {
  it.each([
    ['?checkout=success', 'checkout.success'], ['?checkout=cancelled', 'checkout.cancelled'],
    ['?reactivation=success', 'reactivation.success'], ['?reactivation=cancelled', 'reactivation.cancelled'],
    ['?payment_method=updated', 'payment_method.updated'], ['?payment_method=cancelled', 'payment_method.cancelled'],
  ])('%s → %s', (q, k) => expect(parseReturn(q)).toBe(k))
  it.each(['', '?checkout=', '?checkout=SUCCESS', '?checkout=paid', '?payment_method=success', '?purchase=abc', '?checkout=success%00', '?x=<script>'])('ignores %j', (q) => expect(parseReturn(q)).toBeUndefined())
})

describe('ReturnHandler', () => {
  it('shows the cancelled state, says nothing was charged, and clears the query so a reload does not repeat it', async () => {
    mockApi({})
    mount('?checkout=cancelled')
    expect(screen.getByTestId('return-state')).toHaveTextContent('Checkout cancelled. Nothing was charged.')
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/billing\/invoices$/)
  })
  it('renders nothing for an unknown value and leaves the URL alone', () => {
    mockApi({})
    mount('?checkout=paid')
    expect(screen.queryByTestId('return-state')).toBeNull()
    expect(screen.getByTestId('where')).toHaveTextContent('?checkout=paid')
  })
  it('checkout success: "setting up", then converted only once the subscription is active', async () => {
    let reads = 0
    mockApi({
      [`GET ${T}/subscription`]: () => { reads++; return json({ status: reads < 3 ? 'none' : 'active', plan: 'pro', actions_available: [] }) },
      [`GET ${T}/entitlements`]: () => json({ plan_code: 'pro', version: 2, limits: {} }),
    })
    let converted = 0
    mount('?checkout=success', () => { converted++ })
    expect(screen.getByTestId('return-state')).toHaveTextContent('Payment received — setting up your workspace…')
    await settle(5000)
    expect(reads).toBe(1)
    expect(converted).toBe(0) // still not active: never reported as done
    await settle(5000)
    expect(converted).toBe(0)
    await settle(5000)
    expect(reads).toBe(3)
    expect(converted).toBe(1)
    await settle(60_000)
    expect(reads).toBe(3) // polling stopped once activation passed
  })
  it('reactivation success does not call onConverted (that is for a first checkout)', async () => {
    mockApi({ [`GET ${T}/subscription`]: () => json({ status: 'active', plan: 'pro', actions_available: [] }), [`GET ${T}/entitlements`]: () => json({ plan_code: 'pro', version: 3, limits: {} }) })
    let converted = 0
    mount('?reactivation=success', () => { converted++ })
    expect(screen.getByTestId('return-state')).toHaveTextContent('Payment received — reactivating…')
    await settle(5000)
    expect(converted).toBe(0)
  })
  it('gives up after the reactivation budget and tells the user it can take a few minutes, never "failed"', async () => {
    mockApi({ [`GET ${T}/subscription`]: () => json({ status: 'cancelled', actions_available: [] }) })
    mount('?reactivation=success')
    await settle(185_000)
    const s = screen.getByTestId('return-state')
    expect(s).toHaveTextContent('This can take a few minutes')
    expect(s.textContent).not.toMatch(/fail|error|not charged/i)
  })
  it('a failed read is not a result: polling carries on and finishes when the read works', async () => {
    let n = 0
    mockApi({
      [`GET ${T}/subscription`]: () => (++n < 3 ? new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } }) : json({ status: 'active', actions_available: [] })),
      [`GET ${T}/entitlements`]: () => json({ plan_code: 'pro', version: 2, limits: {} }),
    })
    let converted = 0
    mount('?checkout=success', () => { converted++ })
    await settle(5000 * 3)
    expect(n).toBe(3)
    expect(converted).toBe(1)
  })
  it('card saved: polls the payment methods until a default exists', async () => {
    let n = 0
    mockApi({ [`GET ${T}/payment-methods`]: () => { n++; return json({ items: [{ id: 'pm1', brand: 'visa', last4: '4242', is_default: n >= 2 }] }) } })
    mount('?payment_method=updated')
    expect(screen.getByTestId('return-state')).toHaveTextContent('Card saved — updating your default card…')
    await settle(3000); expect(n).toBe(1)
    await settle(3000); expect(n).toBe(2)
    await settle(30_000); expect(n).toBe(2)
  })
  it('card cancelled: says the card was not changed and does not poll', async () => {
    let n = 0
    mockApi({ [`GET ${T}/payment-methods`]: () => { n++; return json({ items: [] }) } })
    mount('?payment_method=cancelled')
    expect(screen.getByTestId('return-state')).toHaveTextContent('Your card was not changed.')
    await settle(30_000)
    expect(n).toBe(0)
  })
  it('with no return value but a stored purchase, resumes the purchase tracker (never a pay button)', async () => {
    saveResume({ kind: 'seats', purchaseId: 'pur_1' })
    mockApi({ [`GET ${T}/subscription/seats/purchases/:purchase_id`]: () => json({ purchase_id: 'pur_1', status: 'confirmed', kind: 'seats', seats_after: 52 }), [`GET ${T}/subscription`]: () => json({ status: 'active', licensed_seats: 50, actions_available: [] }), [`GET ${T}/seat-usage`]: () => json({ licensed_seats: 50, active_users: 40, pending_invitations: 3 }) })
    mount('')
    await settle(1)
    expect(screen.queryByTestId('return-state')).toBeNull()
    expect(screen.getByTestId('purchase-tracker')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull()
  })
})
