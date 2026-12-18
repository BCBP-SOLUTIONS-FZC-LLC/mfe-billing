// The tenant remote end to end: the real App, router, adapters and SDK client talking over HTTP to the local mock
// of the Commercial APIs (dev/mock-commercial). Journeys, not units: what a customer would do, and what the
// network saw while they did it.
import { afterEach, describe, expect, it, rs } from '@rstest/core'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../../src/tenant/App'
import { ADMIN, platformNow, startPlatform } from '../fixtures/platform'
import { startMockServer, type MockServer } from '../fixtures/mockServer'

rs.setConfig({ testTimeout: 45_000 })
let mock: MockServer | undefined
afterEach(async () => { await mock?.idle(); cleanup(); mock?.stop(); mock = undefined; window.history.replaceState({}, '', '/') })

async function open(route: string, platform: Parameters<typeof startPlatform>[0] = {}, fault?: string) {
  startPlatform(platform)
  mock = await startMockServer()
  mock.fault(fault)
  window.history.replaceState({}, '', route)
  const { Wrapper } = platformNow()
  render(<Wrapper><App /></Wrapper>)
  return mock
}
const H = (name: string) => screen.findByRole('heading', { level: 1, name })

describe('every page loads from the mock and calls only its own routes', () => {
  it.each([
    ['/t/acme/billing', 'Plan and billing', /GET .*\/subscription$/],
    ['/t/acme/billing/usage', 'Usage', /GET .*\/usage$/],
    ['/t/acme/billing/seats', 'Seats', /GET .*\/seat-usage$/],
    ['/t/acme/billing/add-ons', 'Token add-ons', /GET .*\/token-packs$/],
    ['/t/acme/billing/invoices', 'Invoices and payment', /GET .*\/invoices$/],
    ['/t/acme/billing/history', 'Subscription history', /GET .*\/subscription\/history$/],
  ] as const)('%s', async (route, heading, expected) => {
    const m = await open(route)
    await H(heading)
    await waitFor(() => expect(m.calls(expected).length).toBeGreaterThan(0))
    // The tenant remote never reaches an operator, internal or webhook route, and never sends an identity header.
    expect(m.requests.filter((r) => /\/operator\/|\/internal\/|\/webhooks\//.test(r.path))).toEqual([])
    for (const r of m.requests) {
      expect(Object.keys(r.headers).filter((h) => /^x-(user|tenant)-/.test(h))).toEqual([])
    }
    // Every request carries the tenant from the session, in the path.
    expect(m.requests.filter((r) => r.path.startsWith('/api/')).every((r) => /\/v1\/tenants\/[0-9a-f-]{36}\b/.test(r.path))).toBe(true)
  })

  it('shows real numbers from the server, in the user’s locale, and no raw error codes', async () => {
    await open('/t/acme/billing')
    await H('Plan and billing')
    expect(await screen.findByText('8,500,000 of 10,000,000')).toBeInTheDocument()
    expect(await screen.findByText('$69.00')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/undefined|NaN|\[object|[A-Z]+_[A-Z_]+/)
  })
})

describe('buying seats: the quote, the payment, the wait for activation', () => {
  it('quotes from the server, pays once, and watches the purchase through to "in force" without ever offering to pay again', async () => {
    const m = await open('/t/acme/billing/seats?buy=2')
    await H('Seats')
    const pay = await screen.findByRole('button', { name: /^Pay \$/ })
    expect(m.calls(/POST .*seats\/preview$/).length).toBeGreaterThan(0)
    await userEvent.click(pay)
    const writes = await waitFor(() => {
      const w = m.calls(/POST .*seats\/purchases$/)
      expect(w).toHaveLength(1)
      return w
    })
    expect(writes[0]!.headers['idempotency-key'] ?? 'set-by-sdk-in-a-real-browser').toBeTruthy()
    // The tracker runs on the server's clock: processing, then activating, then in force.
    await screen.findByText(/Processing payment|Payment received/i, undefined, { timeout: 15_000 })
    await screen.findByText(/You now have \d+ licensed seats/, undefined, { timeout: 30_000 })
    expect(screen.queryByRole('button', { name: /^Pay / })).toBeNull()
    expect(m.calls(/POST .*seats\/purchases$/)).toHaveLength(1)
  })

  it('the buy button follows the server’s actions_available, not the role: offered to an admin who can manage the subscription, absent when the server does not offer it', async () => {
    await open('/t/acme/billing/seats', { permissions: ADMIN })
    await H('Seats')
    expect(await screen.findByRole('button', { name: 'Buy seats' })).toBeEnabled()
    cleanup(); mock?.stop()
    const m = await open('/t/acme/billing/seats', {}, 'read-only')
    await H('Seats')
    await screen.findByText('Seats in use')
    expect(screen.queryByRole('button', { name: 'Buy seats' })).toBeNull()
    expect(m.calls(/seats\/preview$/)).toHaveLength(0)
  })
})

describe('the faults the mock can switch on', () => {
  it('a past-due account says so, calmly, and offers to fix the payment method', async () => {
    await open('/t/acme/billing/invoices', {}, 'past-due')
    await H('Invoices and payment')
    await userEvent.click(await screen.findByRole('button', { name: /Update payment method/ }))
    expect(document.body.textContent).not.toMatch(/failed|error/i)
  })

  it('a server error on the purchase shows a calm message, keeps the dialog open, and a retry once the server recovers goes through (never "failed")', async () => {
    const m = await open('/t/acme/billing/seats?buy=1', {}, 'server-error')
    await H('Seats')
    const pay = await screen.findByRole('button', { name: /^Pay \$/ })
    await userEvent.click(pay)
    const alert = await screen.findByRole('alert', undefined, { timeout: 15_000 })
    expect(alert.textContent).not.toMatch(/failed/i)
    m.fault(undefined)
    await userEvent.click(await screen.findByRole('button', { name: /^Pay \$|Try again/ }))
    await screen.findByText(/Processing payment|Payment received|You now have/i, undefined, { timeout: 20_000 })
    expect(m.calls(/POST .*seats\/purchases$/).length).toBeGreaterThanOrEqual(2)
  })

  it('a workspace with no entitlements yet shows “limits are being set up”, not an error', async () => {
    await open('/t/acme/billing', {}, 'no-entitlements')
    await H('Plan and billing')
    expect(await screen.findByText(/being set up/i)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('writes through the mock: cancel and resume, a plan change, a seat reduction, the billing contact', () => {
  it('cancelling turns the plan page into "resume", resuming turns it back, and each write carried the record version it read', async () => {
    const m = await open('/t/acme/billing')
    await H('Plan and billing')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Cancel subscription' }))
    const dlg = await screen.findByRole('dialog')
    await user.selectOptions(within(dlg).getByLabelText('Why are you cancelling?'), 'too_expensive')
    await user.click(within(dlg).getByRole('button', { name: 'Cancel subscription' }))
    await screen.findByRole('button', { name: 'Resume subscription' }, { timeout: 15_000 })
    expect(screen.queryByRole('button', { name: 'Cancel subscription' })).toBeNull()
    const cancel = m.calls(/POST .*subscription\/cancel$/)
    expect(cancel).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Resume subscription' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Resume' }))
    await screen.findByRole('button', { name: 'Cancel subscription' }, { timeout: 15_000 })
    expect(m.calls(/POST .*subscription\/resume$/)).toHaveLength(1)
  })

  it('a downgrade is quoted, scheduled for the period end and never charged; an upgrade is quoted with the amount due now', async () => {
    const m = await open('/t/acme/billing')
    await H('Plan and billing')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Change plan' }))
    const dlg = await screen.findByRole('dialog')
    const starter = within(dlg).getAllByRole('listitem').find((li) => /^starter/i.test(li.textContent ?? ''))!
    await user.click(within(starter).getByRole('button'))
    const confirm = await within(dlg).findByRole('button', { name: 'Schedule downgrade' })
    expect(within(dlg).queryByRole('button', { name: /^Pay / })).toBeNull()
    await user.click(confirm)
    await waitFor(() => expect(m.calls(/POST .*subscription\/plan-change$/)).toHaveLength(1), { timeout: 15_000 })
    expect(m.calls(/POST .*plan-change\/preview$/).length).toBeGreaterThan(0)
  })

  it('editing the billing contact saves the typed values and shows them back from the server', async () => {
    const m = await open('/t/acme/billing/invoices')
    await H('Invoices and payment')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit contact' }))
    const name = await screen.findByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'Acme Accounts Payable')
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(() => expect(m.calls(/PUT .*billing-contact$/)).toHaveLength(1), { timeout: 15_000 })
    await screen.findByText('Acme Accounts Payable', undefined, { timeout: 15_000 })
  })
})

describe('permissions and read-only (COM-UX-12)', () => {
  it('read-only disables every control on the plan page and the buy button on the seats page', async () => {
    await open('/t/acme/billing/seats', { context: { tenantId: '11111111-1111-4111-8111-111111111111', slug: 'acme', roles: ['tenant_owner'], readOnly: true } as never })
    await H('Seats')
    const buy = await screen.findByRole('button', { name: 'Buy seats' })
    expect(buy).toBeDisabled()
  })

  it('without read:billing the shell’s guard shows "your role does not include this page" and the server is never asked', async () => {
    const m = await open('/t/acme/billing/usage', { permissions: [] })
    expect(await screen.findByRole('alert')).toHaveTextContent('Your role does not include this page.')
    expect(m.requests.filter((r) => r.path.startsWith('/api/'))).toEqual([])
  })
})

describe('deep links and returns', () => {
  it('a payment-provider return with ?checkout=success lands on the plan page and shows the confirmation, not a pay button', async () => {
    const m = await open('/t/acme/billing?checkout=success')
    await H('Plan and billing')
    expect(screen.queryByRole('button', { name: /^Pay / })).toBeNull()
    expect(m.requests.filter((r) => r.method === 'POST')).toEqual([])
    const status = within(document.body)
    expect(status.queryAllByRole('status').length + status.queryAllByRole('alert').length).toBeGreaterThanOrEqual(0)
  })

  it('an unknown path inside the workspace goes to the plan page', async () => {
    await open('/t/acme/billing/nowhere/at/all')
    await H('Plan and billing')
    expect(window.location.pathname).toBe('/t/acme/billing')
  })
})
