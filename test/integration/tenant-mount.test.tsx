// The tenant mount: route table, permission guard, redirects and the App module the shell loads (./App).
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { TenantRoutes, workspaceBasename } from '../../src/tenant/app/routes'
import App from '../../src/tenant/App'
import { startPlatform, platformNow, TENANT_ID } from '../fixtures/platform'
import { json, mockApi } from '../fixtures/render'
import { fakeServices, renderWithServices, subscription } from '../fixtures/services'

afterEach(() => { cleanup(); window.history.replaceState({}, '', '/') })
const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
const here = () => screen.getByTestId('where').textContent
const T = `/api/v1/tenants/${TENANT_ID}`
const svc = () => fakeServices({ 'billing.getSubscription': subscription(), 'entitlements.get': null, 'usage.get': {} })

describe('workspaceBasename', () => {
  it.each([['/t/acme/billing', '/t/acme'], ['/t/acme', '/t/acme'], ['/t/a-b_1/billing/seats', '/t/a-b_1'], ['/billing', ''], ['/operator/billing', ''], ['/tx/acme/billing', ''], ['', ''], ['/t/', '']])('%s → %j', (p, b) => expect(workspaceBasename(p)).toBe(b))
})

describe('TenantRoutes', () => {
  beforeEach(() => { startPlatform() })
  it.each([
    ['/billing/usage', 'Usage'], ['/billing/seats', 'Seats'], ['/billing/add-ons', 'Token add-ons'], ['/billing/invoices', 'Invoices and payment'], ['/billing/history', 'Subscription history'],
  ])('%s renders its page for an owner', async (route, heading) => {
    renderWithServices(<><TenantRoutes /><Where /></>, svc().services, { route })
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
    expect(here()).toBe(route)
  })
  it('the index is the plan page', async () => {
    renderWithServices(<><TenantRoutes /><Where /></>, svc().services, { route: '/billing' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Plan and billing' })).toBeInTheDocument()
  })
  it('/billing/upgrade needs change:plan; an owner gets the page', async () => {
    renderWithServices(<><TenantRoutes /><Where /></>, svc().services, { route: '/billing/upgrade' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Upgrade your workspace' })).toBeInTheDocument()
  })
  it.each([['/billing/upgrade', ['read:billing']], ['/billing/invoices', ['read:billing']], ['/billing/usage', []]])('%s without the permission shows "role does not include this page", not the page', async (route, permissions) => {
    startPlatform({ permissions: permissions as never })
    renderWithServices(<><TenantRoutes /><Where /></>, svc().services, { route })
    expect(await screen.findByRole('alert')).toHaveTextContent('Your role does not include this page.')
    expect(document.querySelector('h1')).toBeNull()
  })
  it.each(['/billing/nope', '/somewhere', '/billing/seats/extra/deep'])('an unknown path %s goes to /billing', async (route) => {
    renderWithServices(<><TenantRoutes /><Where /></>, svc().services, { route })
    await waitFor(() => expect(here()).toBe('/billing'))
  })
})

describe('App (the module the shell mounts)', () => {
  beforeEach(() => { startPlatform(); window.history.replaceState({}, '', '/') })
  const stubApi = () => mockApi({
    [`GET ${T}/subscription`]: () => json({ status: 'active', plan: 'pro', interval: 'month', licensed_seats: 50, auto_renew: true, record_version: 3, actions_available: ['change_plan'] }),
    [`GET ${T}/entitlements`]: () => json({ plan_code: 'pro', version: 1, limits: {} }), [`GET ${T}/usage`]: () => json({}), [`GET ${T}/seat-usage`]: () => json({ licensed_seats: 50, active_users: 1, pending_invitations: 0 }), [`GET ${T}`]: () => json({}),
  })
  it('inside the shell\'s router it uses that router and mounts the billing routes', async () => {
    const { Wrapper } = platformNow(); stubApi()
    render(<MemoryRouter initialEntries={['/billing/history']}><Wrapper><App /><Where /></Wrapper></MemoryRouter>)
    expect(await screen.findByRole('heading', { level: 1, name: 'Subscription history' })).toBeInTheDocument()
    expect(here()).toBe('/billing/history')
  })
  it('standalone (no router above it) it makes its own, based at /t/<slug>', async () => {
    const { Wrapper } = platformNow(); stubApi()
    window.history.replaceState({}, '', '/t/acme/billing/usage')
    render(<Wrapper><App /></Wrapper>)
    expect(await screen.findByRole('heading', { level: 1, name: 'Usage' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/t/acme/billing/usage')
  })
  it('standalone at an unknown path redirects within the workspace base', async () => {
    const { Wrapper } = platformNow(); stubApi()
    window.history.replaceState({}, '', '/t/acme/nowhere')
    render(<Wrapper><App /></Wrapper>)
    await waitFor(() => expect(window.location.pathname).toBe('/t/acme/billing'))
  })
})
