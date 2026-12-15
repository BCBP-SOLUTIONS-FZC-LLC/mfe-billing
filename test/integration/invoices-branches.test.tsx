// InvoicesPage variants with the fake services: sparse data, filters, payment-method display, reactivation states.
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { InvoicesPage } from '../../src/tenant/presentation/pages/InvoicesPage'
import { startPlatform } from '../fixtures/platform'
import { fail, fakeServices, renderWithServices, subscription, usd } from '../fixtures/services'

afterEach(cleanup)
beforeEach(() => { startPlatform() })
const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
const base = (o: Record<string, unknown> = {}) => ({ 'billing.getSubscription': subscription({ actions: ['view_invoices', 'edit_billing_contact', 'update_payment_method'] }), 'billing.listPaymentMethods': { canManage: true, items: [] }, 'billing.getContact': { recordVersion: 2 }, 'billing.listInvoices': { items: [] }, ...o })
const page = (o: Record<string, unknown>, route = '/billing/invoices') => { const f = fakeServices(base(o)); renderWithServices(<Routes><Route path="/billing/invoices" element={<><InvoicesPage /><Where /></>} /></Routes>, f.services, { route }); return f }

describe('InvoicesPage: sparse and variant data', () => {
  it('a contact with nothing filled in shows dashes, and Edit opens a form with empty fields', async () => {
    page({})
    const dl = (await screen.findByText('Name')).closest('dl') as HTMLElement
    expect(within(dl).getAllByText('—')).toHaveLength(5)
    await userEvent.click(screen.getByRole('button', { name: 'Edit contact' }))
    expect(screen.getByLabelText('Name')).toHaveValue('')
    expect(screen.getByLabelText('Tax ID')).toHaveValue('')
  })
  it('the contact form uppercases the country, sends a record version of 0 when the server gave none, and returns to the read view after saving', async () => {
    const f = page({ 'billing.getContact': {}, 'billing.updateContact': {} })
    await userEvent.click(await screen.findByRole('button', { name: 'Edit contact' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.co' } })
    fireEvent.change(screen.getByLabelText(/^Country/), { target: { value: 'ae' } })
    await userEvent.click(screen.getByRole('button', { name: /Save/ }))
    await waitFor(() => expect(f.all('billing.updateContact')).toHaveLength(1))
    expect(f.last('billing.updateContact')!.args[0]).toMatchObject({ country: 'AE', recordVersion: 0 })
    await waitFor(() => expect(screen.queryByLabelText('Name')).toBeNull())
  })
  it('the payment method list: brand, last four and expiry; the default badge; an expiring card is flagged; a card with no expiry shows none', async () => {
    const soon = new Date(); soon.setMonth(soon.getMonth() + 1)
    page({ 'billing.listPaymentMethods': { canManage: true, items: [{ id: 'a', brand: 'visa', last4: '4242', expMonth: soon.getMonth() + 1, expYear: soon.getFullYear(), isDefault: true }, { id: 'b', brand: 'amex', last4: '0005', expMonth: 1, expYear: 2099, isDefault: false }, { id: 'c', isDefault: false }] } })
    expect(await screen.findByText(/visa •••• 4242/)).toBeInTheDocument()
    const items = screen.getAllByRole('listitem')
    expect(within(items[0]!).getByText('Default')).toBeInTheDocument()
    expect(within(items[0]!).getByText('Expires soon')).toBeInTheDocument()
    expect(within(items[1]!).queryByText('Expires soon')).toBeNull()
    expect(within(items[1]!).getByText(/01\/2099/)).toBeInTheDocument()
    expect(items[2]!.textContent).not.toMatch(/undefined|NaN|\d\d\//)
  })
  it('no card: "Invoiced by our team." when managed manually, "None" otherwise', async () => {
    page({ 'billing.getSubscription': subscription({ provider: 'manual', actions: [] }) })
    expect(await screen.findByText('Invoiced by our team.')).toBeInTheDocument()
    cleanup()
    page({})
    await screen.findByText('Payment method')
    expect(await screen.findAllByText('Nothing to show yet.')).not.toHaveLength(0)
  })
  it('an invoice with no number shows its id; an unknown status shows its raw value; no issue date shows a dash; a link only for allow-listed https', async () => {
    page({ 'billing.listInvoices': { items: [
      { id: 'inv_1', status: 'paid', amountDue: usd(100), amountPaid: usd(100), issuedAt: '2026-11-01T00:00:00Z', hostedInvoiceUrl: 'https://invoice.stripe.com/i/1' },
      { id: 'inv_2', number: 'N-2', status: 'mystery', hostedInvoiceUrl: 'https://evil.example/i/2' },
    ] } })
    const rows = await screen.findAllByRole('row')
    expect(within(rows[1]!).getByText('inv_1')).toBeInTheDocument()
    expect(within(rows[1]!).getByRole('link', { name: 'View' })).toHaveAttribute('href', 'https://invoice.stripe.com/i/1')
    expect(within(rows[2]!).getByText('N-2')).toBeInTheDocument()
    expect(within(rows[2]!).getByText('mystery')).toBeInTheDocument()
    expect(within(rows[2]!).getAllByRole('cell')[4]).toHaveTextContent('—')
    expect(within(rows[2]!).queryByRole('link')).toBeNull()
  })
})

describe('InvoicesPage: filters', () => {
  it('start from the URL; choosing a status sets it and refetches; choosing "All" removes it', async () => {
    const f = page({}, '/billing/invoices?status=paid&kind=subscription')
    await screen.findByText('Invoices')
    expect(f.last('billing.listInvoices')!.args[0]).toEqual({ status: 'paid', kind: 'subscription' })
    const select = screen.getByLabelText('Status')
    expect(select).toHaveValue('paid')
    fireEvent.change(select, { target: { value: 'open' } })
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('status=open'))
    fireEvent.change(select, { target: { value: '' } })
    await waitFor(() => expect(screen.getByTestId('where').textContent).not.toContain('status='))
    expect(screen.getByTestId('where').textContent).toContain('kind=subscription')
  })
  it('without filters nothing extra is sent', async () => {
    const f = page({})
    await screen.findByText('Invoices')
    expect(f.last('billing.listInvoices')!.args[0]).toEqual({})
  })
})

describe('InvoicesPage: lapsed subscriptions', () => {
  it('past due with a date shows when the last payment failed; without a date it does not mention one', async () => {
    page({ 'billing.getSubscription': subscription({ status: 'past_due', pastDueSince: '2026-12-01T00:00:00Z', actions: ['reactivate'] }) })
    expect(await screen.findByText(/^Your last payment failed on /)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pay now' })).toBeEnabled()
    cleanup()
    page({ 'billing.getSubscription': subscription({ status: 'past_due', actions: ['reactivate'] }) })
    await screen.findByRole('heading', { name: 'Payment issue' })
    expect(screen.queryByText(/last payment failed/)).toBeNull()
  })
  it('cancelled offers Reactivate, and a refusal shows its message', async () => {
    const f = page({ 'billing.getSubscription': subscription({ status: 'cancelled', actions: ['reactivate'] }), 'billing.reactivate': fail({ status: 409, code: 'SUBSCRIPTION_NOT_LAPSED' }) })
    await userEvent.click(await screen.findByRole('button', { name: 'Reactivate' }))
    expect(await screen.findByText('Your subscription is already active.')).toBeInTheDocument()
    expect(f.all('billing.reactivate')).toHaveLength(1)
  })
  it('an active subscription has no reactivation section', async () => {
    page({})
    await screen.findByText('Invoices')
    expect(screen.queryByRole('heading', { name: 'Payment issue' })).toBeNull()
  })
})
