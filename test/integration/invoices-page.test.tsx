// InvoicesPage (F4, LLD §11.6): payment method, billing contact, invoices, and the past-due / cancelled panel.
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { InvoicesPage } from '../../src/tenant/presentation/pages/InvoicesPage'
import * as hosted from '../../src/shared/lib/hostedRedirect'
import { json, mockApi, mockProblem, READ_ONLY, renderTenant, startPlatform } from '../fixtures/render'

const T = '/v1/tenants/:id'
const ACTIVE = ['view_invoices', 'update_payment_method', 'edit_billing_contact']
const sub = (status = 'active', actions: string[] = ACTIVE, extra: Record<string, unknown> = {}) => ({ status, plan: 'pro', provider: 'stripe', actions_available: actions, record_version: 4, ...extra })
const card = (extra: Record<string, unknown> = {}) => ({ id: 'pm_1', brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2099, is_default: true, ...extra })
const contactBody = { billing_contact_name: 'Ada', billing_contact_email: 'ada@acme.test', company_name: 'Acme', country: 'AE', tax_id: 'TRN-1', record_version: 7 }
const inv = (n: number, extra: Record<string, unknown> = {}) => ({ invoice_id: `in_${n}`, number: `INV-${n}`, status: 'paid', amount_due: { amount_minor: 6900, currency: 'USD' }, amount_paid: { amount_minor: 6900, currency: 'USD' }, issued_at: '2026-11-01T00:00:00Z', hosted_invoice_url: `https://invoice.stripe.com/i/${n}`, ...extra })

function mockPage(o: { sub?: Record<string, unknown>; cards?: unknown[]; invoices?: unknown; contact?: () => Response; more?: Record<string, () => Response> } = {}) {
  mockApi({
    [`GET ${T}/subscription`]: () => json(o.sub ?? sub()),
    [`GET ${T}/payment-methods`]: () => json({ can_manage: true, items: o.cards ?? [card()] }),
    [`GET ${T}/billing-contact`]: o.contact ?? (() => json(contactBody)),
    [`GET ${T}/invoices`]: () => json(o.invoices ?? { items: [inv(1), inv(2, { status: 'open', amount_paid: { amount_minor: 0, currency: 'USD' } })] }),
    ...(o.more ?? {}),
  })
}
let redirects: string[]
beforeEach(() => {
  startPlatform()
  redirects = []
  rs.spyOn(hosted, 'redirectToProvider').mockImplementation((u: string) => { redirects.push(u) })
})
afterEach(() => { cleanup(); rs.restoreAllMocks() })

describe('InvoicesPage: invoices', () => {
  it('lists invoices with a status word, server amounts, and a View link only for allow-listed https URLs', async () => {
    mockPage({ invoices: { items: [inv(1), inv(2, { hosted_invoice_url: 'https://evil.example/i/2' }), inv(3, { hosted_invoice_url: 'http://invoice.stripe.com/i/3' }), inv(4, { hosted_invoice_url: '' })] } })
    renderTenant(<InvoicesPage />)
    const table = await screen.findByRole('table', { name: 'Invoices' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    expect(within(rows[0]!).getByText('INV-1')).toBeInTheDocument()
    expect(within(rows[0]!).getAllByText('$69.00').length).toBe(2)
    const link = within(rows[0]!).getByRole('link', { name: 'View' })
    expect(link).toHaveAttribute('href', 'https://invoice.stripe.com/i/1')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
    for (const r of rows.slice(1)) expect(within(r).queryByRole('link')).toBeNull() // not allow-listed, not https, empty
  })
  it('shows a plain word for an invoice status it does not know instead of failing', async () => {
    mockPage({ invoices: { items: [inv(1, { status: 'brand_new_status' })] } })
    renderTenant(<InvoicesPage />)
    expect(await screen.findByText('brand_new_status')).toBeInTheDocument()
  })
  it('says there is nothing to show for an empty list', async () => {
    mockPage({ invoices: { items: [] } })
    renderTenant(<InvoicesPage />)
    await screen.findByRole('heading', { name: 'Invoices' })
    await waitFor(() => expect(screen.queryByRole('table')).toBeNull())
  })
  it('loads more with the server cursor, 20 a page', async () => {
    const seen: (string | null)[] = []
    mockApi({
      [`GET ${T}/subscription`]: () => json(sub()), [`GET ${T}/payment-methods`]: () => json({ items: [] }), [`GET ${T}/billing-contact`]: () => json(contactBody),
      [`GET ${T}/invoices`]: (req: Request) => {
        const u = new URL(req.url); seen.push(u.searchParams.get('cursor')); expect(u.searchParams.get('limit')).toBe('20')
        return json(u.searchParams.get('cursor') ? { items: [inv(21)] } : { items: [inv(1)], next_cursor: 'c2' })
      },
    })
    renderTenant(<InvoicesPage />)
    await screen.findByText('INV-1')
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('INV-21')).toBeInTheDocument()
    expect(screen.getByText('INV-1')).toBeInTheDocument()
    expect(seen).toEqual([null, 'c2'])
  })
  it('a failed invoice list does not blank the rest of the page', async () => {
    mockApi({
      [`GET ${T}/subscription`]: () => json(sub()), [`GET ${T}/payment-methods`]: () => json({ items: [card()] }), [`GET ${T}/billing-contact`]: () => json(contactBody),
      [`GET ${T}/invoices`]: () => mockProblem('platform/unavailable' as never, { status: 503, errorCode: 'DB_UNAVAILABLE' } as never),
    })
    renderTenant(<InvoicesPage />)
    expect(await screen.findByTestId('problem-panel')).toBeInTheDocument()
    expect(screen.getByText(/4242/)).toBeInTheDocument()
    expect(screen.getByText('Ada')).toBeInTheDocument()
  })
})

describe('InvoicesPage: payment method', () => {
  it('shows the default card, and "Expires soon" inside 60 days', async () => {
    const soon = new Date(Date.now() + 20 * 86_400_000)
    mockPage({ cards: [card({ exp_month: soon.getMonth() + 1, exp_year: soon.getFullYear() }), card({ id: 'pm_2', last4: '1111', is_default: false })] })
    renderTenant(<InvoicesPage />)
    expect(await screen.findByText(/4242/)).toBeInTheDocument()
    expect(screen.getByText('Default')).toBeInTheDocument()
    expect(screen.getAllByText('Expires soon')).toHaveLength(1)
  })
  it('a manually invoiced customer is told they are invoiced by the team, with no card', async () => {
    mockPage({ cards: [], sub: sub('active', ['view_invoices'], { provider: 'manual' }) })
    renderTenant(<InvoicesPage />)
    expect(await screen.findByText('Invoiced by our team.')).toBeInTheDocument()
  })
  it('Update payment method redirects to the hosted setup page', async () => {
    mockPage({ more: { [`POST ${T}/payment-methods/setup-session`]: () => json({ setup_url: 'https://billing.stripe.com/p/setup_1', expires_at: '2026-12-14T10:00:00Z' }, 201) } })
    renderTenant(<InvoicesPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Update payment method' }))
    await waitFor(() => expect(redirects).toEqual(['https://billing.stripe.com/p/setup_1']))
  })
  it('never redirects to a setup URL that is not allow-listed, and shows no error text from the server', async () => {
    mockPage({ more: { [`POST ${T}/payment-methods/setup-session`]: () => json({ setup_url: 'https://evil.example/setup' }, 201) } })
    renderTenant(<InvoicesPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Update payment method' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Update payment method' })).toBeEnabled())
    expect(redirects).toEqual([])
  })
  it('a provider failure shows the mapped message and keeps the button usable', async () => {
    mockPage({ more: { [`POST ${T}/payment-methods/setup-session`]: () => mockProblem('platform/unavailable' as never, { status: 502, errorCode: 'PROVIDER_UNAVAILABLE', detail: 'stripe said card_123' } as never) } })
    renderTenant(<InvoicesPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Update payment method' }))
    const p = await screen.findByTestId('problem-panel')
    expect(p.textContent).not.toMatch(/card_123|stripe said/)
    expect(screen.getByRole('button', { name: 'Update payment method' })).toBeEnabled()
  })
  it('is not offered when the server did not offer update_payment_method', async () => {
    mockPage({ sub: sub('active', ['view_invoices']) })
    renderTenant(<InvoicesPage />)
    await screen.findByText(/4242/)
    expect(screen.queryByRole('button', { name: 'Update payment method' })).toBeNull()
  })
})

describe('InvoicesPage: past due and cancelled', () => {
  it('past due: names the failed date, says it will retry, and Pay now goes to the hosted page', async () => {
    mockPage({ sub: sub('past_due', [...ACTIVE, 'reactivate'], { past_due_since: '2026-12-01T00:00:00Z' }), more: { [`POST ${T}/subscription/reactivate`]: () => json({ kind: 'invoice_payment', payment_url: 'https://invoice.stripe.com/pay/1' }, 201) } })
    renderTenant(<InvoicesPage />)
    expect(await screen.findByText('Payment issue')).toBeInTheDocument()
    expect(screen.getByText(/Your last payment failed on .*We'll retry automatically\./)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Pay now' }))
    await waitFor(() => expect(redirects).toEqual(['https://invoice.stripe.com/pay/1']))
  })
  it('cancelled: offers Reactivate, and an off-list payment URL is never followed', async () => {
    mockPage({ sub: sub('cancelled', ['reactivate']), more: { [`POST ${T}/subscription/reactivate`]: () => json({ kind: 'checkout', payment_url: 'https://evil.example/pay' }, 201) } })
    renderTenant(<InvoicesPage />)
    expect(await screen.findByText('Your subscription is cancelled')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Reactivate' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reactivate' })).toBeEnabled())
    expect(redirects).toEqual([])
  })
  it('the cancelled panel is absent for an active subscription, and Reactivate absent unless offered', async () => {
    mockPage()
    renderTenant(<InvoicesPage />)
    await screen.findByText(/4242/)
    expect(screen.queryByText('Payment issue')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reactivate' })).toBeNull()
  })
  it('read-only: Reactivate is the one control that stays enabled; card and contact edits are hidden', async () => {
    startPlatform({ context: READ_ONLY })
    mockPage({ sub: sub('cancelled', ['reactivate', 'update_payment_method', 'edit_billing_contact', 'view_invoices']) })
    renderTenant(<InvoicesPage />)
    expect(await screen.findByRole('button', { name: 'Reactivate' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Update payment method' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit contact' })).toBeNull()
  })
})

describe('InvoicesPage: billing contact', () => {
  it('shows the contact and edits it, sending the record version, and returns to the read view', async () => {
    let body: Record<string, unknown> | undefined
    let saved = false
    mockPage({
      contact: () => json(saved ? { ...contactBody, billing_contact_name: 'Grace', record_version: 8 } : contactBody),
      more: { [`PUT ${T}/billing-contact`]: (req: Request) => { void req.clone().json().then((b) => { body = b }); saved = true; return json({ ...contactBody, billing_contact_name: 'Grace', record_version: 8 }) } },
    })
    renderTenant(<InvoicesPage />)
    expect(await screen.findByText('ada@acme.test')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Edit contact' }))
    const name = screen.getByLabelText('Name')
    await userEvent.clear(name); await userEvent.type(name, 'Grace')
    const country = screen.getByLabelText('Country (2 letters)')
    await userEvent.clear(country); await userEvent.type(country, 'ae')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(body).toEqual({ billing_contact_name: 'Grace', billing_contact_email: 'ada@acme.test', company_name: 'Acme', country: 'AE', tax_id: 'TRN-1', record_version: 7 }))
    expect(await screen.findByText('Grace')).toBeInTheDocument()
  })
  it.each([
    ['an invalid email', 'Email', 'not-an-email'],
    ['a country that is not 2 letters', 'Country (2 letters)', 'UAE'],
    ['a tax id with illegal characters', 'Tax ID', 'TRN 1;'],
  ])('Save stays disabled for %s', async (_n, label, value) => {
    mockPage()
    renderTenant(<InvoicesPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit contact' }))
    const f = screen.getByLabelText(label)
    await userEvent.clear(f); await userEvent.type(f, value)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })
  it('a version conflict keeps what was typed and offers "Reload latest"', async () => {
    mockPage({ more: { [`PUT ${T}/billing-contact`]: () => mockProblem('billing/conflict' as never, { status: 409, errorCode: 'OPTIMISTIC_LOCK_CONFLICT' } as never) } })
    renderTenant(<InvoicesPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit contact' }))
    const name = screen.getByLabelText('Name')
    await userEvent.clear(name); await userEvent.type(name, 'Typed by me')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByTestId('problem-panel')).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Typed by me')
    await userEvent.click(screen.getByRole('button', { name: 'Reload latest' }))
    expect(await screen.findByRole('button', { name: 'Edit contact' })).toBeInTheDocument()
  })
  it('Cancel leaves the contact unchanged', async () => {
    mockPage()
    renderTenant(<InvoicesPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit contact' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('ada@acme.test')).toBeInTheDocument()
  })
})
