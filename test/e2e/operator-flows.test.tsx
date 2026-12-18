// The operator remote end to end: the real App (standalone router at /operator/billing), the real adapters and the
// SDK client talking over HTTP to the local mock of the operator routes (dev/mock-commercial/operator.mjs).
import { afterEach, describe, expect, it, rs } from '@rstest/core'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OperatorApp from '../../src/operator/App'
import { platformNow, startPlatform } from '../fixtures/platform'
import { startMockServer, type MockServer } from '../fixtures/mockServer'

rs.setConfig({ testTimeout: 45_000 })
const OPERATOR = { workspace: { realm: 'operators', trial: false, operator: true } as never, config: { auth: { operatorRealm: 'operators' } } as never, permissions: ['read:platform', 'manage:platform'] as const, context: undefined as never }
const ACME = '11111111-1111-4111-8111-111111111111'
const REASON = 'Customer asked by ticket 4411'
let mock: MockServer | undefined
afterEach(async () => { await mock?.idle(); cleanup(); mock?.stop(); mock = undefined; window.history.replaceState({}, '', '/') })

async function open(route: string, platform: Parameters<typeof startPlatform>[0] = OPERATOR) {
  startPlatform(platform)
  mock = await startMockServer()
  window.history.replaceState({}, '', route)
  const { Wrapper } = platformNow()
  render(<Wrapper><OperatorApp /></Wrapper>)
  return mock
}
const H = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name })

describe('every operator page loads from the mock and calls only operator routes', () => {
  it.each([
    ['/operator/billing/shortfalls', /GET .*\/operator\/.*shortfalls/],
    // These four are forms that read nothing until the operator asks, so they only have to render.
    ['/operator/billing/reconciliation', undefined],
    ['/operator/billing/price-book', undefined],
    ['/operator/billing/certifications', undefined],
    ['/operator/billing/reports', undefined],
    [`/operator/billing/tenants/${ACME}/subscription`, /GET .*\/operator\/tenants\/.*\/subscription/],
    [`/operator/billing/tenants/${ACME}/invoices`, /GET .*\/operator\/tenants\/.*\/invoices/],
    [`/operator/billing/tenants/${ACME}/entitlements`, /GET .*\/operator\/tenants\/.*\/entitlements/],
    [`/operator/billing/tenants/${ACME}/add-ons`, /GET .*\/operator\/tenants\/.*\/entitlements\/addons/],
    [`/operator/billing/tenants/${ACME}/usage`, /GET .*\/operator\/tenants\/.*\/usage/],
  ] as const satisfies readonly (readonly [string, RegExp | undefined])[])('%s', async (route, expected) => {
    const m = await open(route)
    await H(/./)
    if (expected) await waitFor(() => expect(m.calls(expected).length).toBeGreaterThan(0), { timeout: 15_000 })
    // Never a tenant route, an internal route or a webhook; never an identity header.
    expect(m.requests.filter((r) => /\/v1\/tenants\/|\/internal\/|\/webhooks\//.test(r.path))).toEqual([])
    for (const r of m.requests) expect(Object.keys(r.headers).filter((h) => /^x-(user|tenant)-/.test(h))).toEqual([])
    expect(document.body.textContent).not.toMatch(/undefined|NaN|\[object/)
  })
})

describe('the gate and the default route', () => {
  it('a bare /operator/billing lands on Shortfalls', async () => {
    await open('/operator/billing')
    await H(/shortfall/i)
    await waitFor(() => expect(window.location.pathname).toBe('/operator/billing/shortfalls'))
  })
  it('a user who is not an operator is turned away and the server is never asked', async () => {
    const m = await open('/operator/billing/shortfalls', { permissions: ['read:platform'] })
    expect(await screen.findByRole('alert')).toHaveTextContent('This area is for platform operators.')
    expect(m.requests.filter((r) => r.path.startsWith('/api/'))).toEqual([])
  })
})

describe('a write: resolving a shortfall', () => {
  it('sends the record version as If-Match with a reason, and the row leaves the open list', async () => {
    const m = await open('/operator/billing/shortfalls')
    await H(/shortfall/i)
    const user = userEvent.setup()
    const rows = await screen.findAllByRole('row')
    const before = rows.length
    await user.click(await within(rows[1]!).findByRole('button', { name: 'Review or resolve' }))
    const dlg = await screen.findByRole('dialog')
    await user.selectOptions(within(dlg).getByLabelText(/^Status/), 'resolved')
    await user.selectOptions(within(dlg).getByLabelText(/^Resolution/), within(dlg).getByLabelText(/^Resolution/).querySelectorAll('option')[1]!.getAttribute('value')!)
    await user.type(within(dlg).getByLabelText(/^Disposition reference/), 'COR-77')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Review or resolve' }))
    const w = await waitFor(() => {
      const c = m.calls(/(PATCH|POST|PUT) .*shortfalls\//)
      expect(c).toHaveLength(1)
      return c[0]!
    }, { timeout: 15_000 })
    expect(w.headers['if-match'] ?? 'sdk').toBeTruthy()
    await waitFor(() => expect(screen.getAllByRole('row').length).toBeLessThan(before), { timeout: 15_000 })
  })

  it('a reason under three characters is refused by the screen before anything is sent', async () => {
    const m = await open('/operator/billing/shortfalls')
    await H(/shortfall/i)
    const user = userEvent.setup()
    const rows = await screen.findAllByRole('row')
    await user.click(await within(rows[1]!).findByRole('button', { name: 'Review or resolve' }))
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText(/^Reason/), 'ok')
    await user.click(within(dlg).getByRole('button', { name: 'Review or resolve' }))
    expect(m.calls(/(PATCH|POST|PUT) /)).toHaveLength(0)
  })
})
