// Operator route table, the operator gate and the tenant shell (LLD §5.3, §15, spec §5.10).
import { afterEach, describe, expect, it } from '@rstest/core'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { NsProvider } from '../../src/shared/lib/i18n'
import { OperatorProviders } from '../../src/operator/app/providers/OperatorProviders'
import { OperatorRoutes } from '../../src/operator/app/routes'
import type { Ops } from '../../src/operator/infrastructure/api/ops'
import { startPlatform } from '../fixtures/platform'
import { platformNow } from '../fixtures/platform'
import { fail, fakeOps, TID } from '../fixtures/ops'

afterEach(cleanup)
const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
const OPERATOR = { workspace: { realm: 'operators', trial: false, operator: true } as never, config: { auth: { operatorRealm: 'operators' } } as never, permissions: ['read:platform', 'manage:platform'] as const }

function mount(route: string, ops: Ops) {
  const { Wrapper } = platformNow()
  return render(
    <MemoryRouter initialEntries={[route]}>
      <Wrapper><NsProvider ns="billing-operator"><OperatorProviders ops={ops}><OperatorRoutes /><Where /></OperatorProviders></NsProvider></Wrapper>
    </MemoryRouter>,
  )
}
const base = { 'billing.getSubscription': { plan: 'pro', status: 'active', ledger: [] }, 'entitlements.allShortfalls': { items: [] } }
const here = () => screen.getByTestId('where').textContent

describe('operator gate (a hint only; the server authorises every route)', () => {
  it('shows "for platform operators" to someone who is not an operator', async () => {
    startPlatform({ permissions: ['read:platform'] })
    mount('/shortfalls', fakeOps(base).ops)
    expect(await screen.findByRole('alert')).toHaveTextContent('This area is for platform operators.')
    expect(screen.queryByText('Shortfall queue')).toBeNull()
  })
  it('an operator without read:platform is turned away too', async () => {
    startPlatform({ ...OPERATOR, permissions: [] })
    mount('/shortfalls', fakeOps(base).ops)
    expect(await screen.findByRole('alert')).toHaveTextContent('This area is for platform operators.')
  })
  it('an operator with read:platform gets the page', async () => {
    startPlatform(OPERATOR)
    mount('/shortfalls', fakeOps(base).ops)
    expect(await screen.findByRole('heading', { name: 'Shortfall queue' })).toBeInTheDocument()
  })
})

describe('route table', () => {
  it.each([
    ['/shortfalls', 'Shortfall queue'], ['/reconciliation', 'Reconciliation'], ['/price-book', 'Price book and token packs'],
    ['/certifications', 'Provider certifications'], ['/reports', 'Reports and sync health'],
  ])('%s shows "%s" with no tenant', async (route, heading) => {
    startPlatform(OPERATOR)
    mount(route, fakeOps({ ...base, 'usage.drift': { items: [] } }).ops)
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument()
  })
  it('an unknown path goes to the shortfall queue', async () => {
    startPlatform(OPERATOR)
    mount('/nothing/here', fakeOps(base).ops)
    expect(await screen.findByRole('heading', { name: 'Shortfall queue' })).toBeInTheDocument()
    expect(here()).toBe('/shortfalls')
  })
  it('the reconciliation page also opens at a service and run id', async () => {
    startPlatform(OPERATOR)
    mount('/reconciliation/billing/abc', fakeOps(base).ops)
    expect(await screen.findByRole('heading', { name: 'Reconciliation' })).toBeInTheDocument()
  })
  it('a tenant path with no tab goes to Subscription and keeps the query (the slug)', async () => {
    startPlatform(OPERATOR)
    mount(`/tenants/${TID}?slug=acme`, fakeOps({ ...base, 'directory.find': { id: TID, name: 'Acme Corp', slug: 'acme' } }).ops)
    await screen.findByText('pro · active')
    expect(here()).toBe(`/tenants/${TID}/subscription?slug=acme`)
  })
})

describe('tenant shell (spec §5.10)', () => {
  it('rejects a tenant id that is not a UUID without calling anything', async () => {
    startPlatform(OPERATOR)
    const f = fakeOps(base)
    mount('/tenants/not-a-uuid/subscription', f.ops)
    expect(await screen.findByRole('alert')).toHaveTextContent('This tenant id is not valid.')
    expect(f.calls).toHaveLength(0)
  })
  it('names the tenant from the IAM directory when given ?slug=, and shows slug, plan and status', async () => {
    startPlatform(OPERATOR)
    const f = fakeOps({ ...base, 'directory.find': { id: TID, name: 'Acme Corp', slug: 'acme', plan: 'pro', status: 'active' } })
    mount(`/tenants/${TID}/subscription?slug=acme`, f.ops)
    expect(await screen.findByRole('heading', { name: 'Acme Corp' })).toBeInTheDocument()
    expect(screen.getByText('acme')).toBeInTheDocument()
    expect(f.last('directory.find')?.args).toEqual(['acme', TID])
    expect(screen.queryByText(/could not be identified/)).toBeNull()
  })
  it('with no slug it cannot look the tenant up: shows the id, warns, and disables writes while reads still work', async () => {
    startPlatform(OPERATOR)
    const f = fakeOps(base)
    mount(`/tenants/${TID}/subscription`, f.ops)
    expect(await screen.findByRole('heading', { name: TID })).toBeInTheDocument()
    expect(screen.getByText('This tenant could not be identified. Changes are disabled; reads still work.')).toBeInTheDocument()
    expect(f.all('directory.find')).toHaveLength(0)
    await screen.findByText('pro · active')
    expect(screen.getByRole('button', { name: 'Pause collection' })).toBeDisabled()
  })
  it('a directory that does not know the tenant leaves writes disabled', async () => {
    startPlatform(OPERATOR)
    mount(`/tenants/${TID}/subscription?slug=ghost`, fakeOps({ ...base, 'directory.find': undefined }).ops)
    await screen.findByText('pro · active')
    expect(screen.getByRole('button', { name: 'Pause collection' })).toBeDisabled()
  })
  it('a directory failure leaves reads and the page working', async () => {
    startPlatform(OPERATOR)
    mount(`/tenants/${TID}/subscription?slug=acme`, fakeOps({ ...base, 'directory.find': fail({ status: 403, code: 'FORBIDDEN' }) }).ops)
    expect(await screen.findByText('pro · active')).toBeInTheDocument()
  })
  it('shows the five tabs, each keeping the slug in its link, and the IAM hand-offs', async () => {
    startPlatform(OPERATOR)
    mount(`/tenants/${TID}/usage?slug=acme`, fakeOps({ ...base, 'directory.find': { id: TID, name: 'Acme', slug: 'acme' }, 'usage.month': { periods: [], corrections: [], sync: [] } }).ops)
    const nav = await screen.findByRole('navigation', { name: 'Tenant commercial pages' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual(['Subscription', 'Invoices and credits', 'Entitlements', 'Token add-ons', 'Usage'])
    for (const l of links) expect(l.getAttribute('href')).toMatch(/\?slug=acme$/)
    expect(screen.getByRole('button', { name: 'Feature flags (IAM)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Owner (IAM)' })).toBeInTheDocument()
    await userEvent.click(within(nav).getByRole('link', { name: 'Entitlements' }))
    await waitFor(() => expect(here()).toBe(`/tenants/${TID}/entitlements?slug=acme`))
  })
  it('a slug with characters that need escaping is escaped in the tab links', async () => {
    startPlatform(OPERATOR)
    mount(`/tenants/${TID}/usage?slug=${encodeURIComponent('a&b=c')}`, fakeOps({ ...base, 'usage.month': { periods: [], corrections: [], sync: [] } }).ops)
    const nav = await screen.findByRole('navigation')
    expect(within(nav).getAllByRole('link')[0]!.getAttribute('href')).toContain('?slug=a%26b%3Dc')
  })
})
