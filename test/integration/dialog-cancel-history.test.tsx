// CancelResumeDialogs (F1b/F1c) and HistoryPage (F6).
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { CancelResumeDialogs } from '../../src/tenant/presentation/dialogs/CancelResumeDialogs'
import { HistoryPage } from '../../src/tenant/presentation/pages/HistoryPage'
import { startPlatform } from '../fixtures/platform'
import { fail, fakeServices, renderWithServices, subscription } from '../fixtures/services'

afterEach(cleanup)
beforeEach(() => { startPlatform() })

function Host({ mode, sub = subscription() }: { mode: 'cancel' | 'resume'; sub?: ReturnType<typeof subscription> }) {
  const [m, setM] = useState<'cancel' | 'resume' | undefined>(mode)
  return <CancelResumeDialogs mode={m} onClose={() => setM(undefined)} sub={sub} />
}
const reasonBox = () => screen.getByLabelText('Why are you cancelling?')
const submitCancel = () => screen.getByRole('button', { name: 'Cancel subscription' })

describe('CancelResumeDialogs: cancel', () => {
  it('states the consequences and the date; Cancel stays disabled until a reason is chosen', () => {
    renderWithServices(<Host mode="cancel" />, fakeServices().services)
    expect(screen.getByText(/Your plan stays active until .* read-only for 30 days/)).toBeInTheDocument()
    expect(submitCancel()).toBeDisabled()
    expect(within(reasonBox()).getAllByRole('option')).toHaveLength(6) // placeholder + five reasons
  })
  it('mentions the cancelled downgrade/reduction only when one is scheduled', () => {
    renderWithServices(<Host mode="cancel" />, fakeServices().services)
    expect(screen.queryByText(/will be cancelled too/)).toBeNull()
    cleanup()
    renderWithServices(<Host mode="cancel" sub={subscription({ scheduledReduction: { targetSeats: 10 } as never })} />, fakeServices().services)
    expect(screen.getByText(/will be cancelled too/)).toBeInTheDocument()
  })
  it('sends the record version, the reason, the optional comment and one key; the dialog then closes', async () => {
    const f = fakeServices({ 'billing.cancel': {} })
    renderWithServices(<Host mode="cancel" sub={subscription({ recordVersion: 12 })} />, f.services)
    const user = userEvent.setup()
    await user.selectOptions(reasonBox(), 'too_expensive')
    await user.type(screen.getByLabelText('Anything else? (optional)'), 'Budget cut')
    await user.click(submitCancel())
    await waitFor(() => expect(f.all('billing.cancel')).toHaveLength(1))
    const [input, key] = f.last('billing.cancel')!.args as [Record<string, unknown>, string]
    expect(input).toEqual({ recordVersion: 12, reason: 'too_expensive', comment: 'Budget cut' })
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(screen.queryByLabelText('Why are you cancelling?')).toBeNull())
  })
  it('leaves the comment out when it is empty', async () => {
    const f = fakeServices({ 'billing.cancel': {} })
    renderWithServices(<Host mode="cancel" />, f.services)
    const user = userEvent.setup()
    await user.selectOptions(reasonBox(), 'other')
    await user.click(submitCancel())
    await waitFor(() => expect(f.all('billing.cancel')).toHaveLength(1))
    expect(f.last('billing.cancel')!.args[0]).not.toHaveProperty('comment')
  })
  it('limits the comment to 500 characters', () => {
    renderWithServices(<Host mode="cancel" />, fakeServices().services)
    expect(screen.getByLabelText('Anything else? (optional)')).toHaveAttribute('maxlength', '500')
  })
  it('after a failure the dialog stays open with the message; a retry of the same input reuses the key, changed input gets a new one', async () => {
    let n = 0
    const f = fakeServices({ 'billing.cancel': () => (++n < 3 ? fail({ status: 0, code: 'REQUEST_TIMEOUT' }) : {}) })
    renderWithServices(<Host mode="cancel" />, f.services)
    const user = userEvent.setup()
    await user.selectOptions(reasonBox(), 'too_expensive')
    await user.click(submitCancel())
    await screen.findByTestId('problem-panel')
    await user.click(submitCancel())
    await waitFor(() => expect(f.all('billing.cancel')).toHaveLength(2))
    await user.selectOptions(reasonBox(), 'other')
    await user.click(submitCancel())
    await waitFor(() => expect(f.all('billing.cancel')).toHaveLength(3))
    const [a, b, c] = f.all('billing.cancel').map((x) => x.args[1])
    expect(b).toBe(a)
    expect(c).not.toBe(a)
  })
  it('a conflict (stale record version) shows its message and does not close', async () => {
    const f = fakeServices({ 'billing.cancel': fail({ status: 409, code: 'SUBSCRIPTION_NOT_ACTIVE' }) })
    renderWithServices(<Host mode="cancel" />, f.services)
    const user = userEvent.setup()
    await user.selectOptions(reasonBox(), 'other')
    await user.click(submitCancel())
    expect(await screen.findByText("Your subscription isn't active.")).toBeInTheDocument()
    expect(reasonBox()).toBeInTheDocument()
  })
})

describe('CancelResumeDialogs: resume', () => {
  it('explains what resuming keeps and sends only the record version with a key', async () => {
    const f = fakeServices({ 'billing.resume': {} })
    renderWithServices(<Host mode="resume" sub={subscription({ recordVersion: 3 })} />, f.services)
    expect(screen.getByText(/^Keep your subscription after /)).toBeInTheDocument()
    expect(screen.queryByLabelText('Why are you cancelling?')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Resume' }))
    await waitFor(() => expect(f.all('billing.resume')).toHaveLength(1))
    const [input, key] = f.last('billing.resume')!.args as [Record<string, unknown>, string]
    expect(input).toEqual({ recordVersion: 3 })
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull())
  })
  it('a retry after an unknown outcome reuses the key', async () => {
    let n = 0
    const f = fakeServices({ 'billing.resume': () => (++n === 1 ? fail({ status: 0, code: 'REQUEST_TIMEOUT' }) : {}) })
    renderWithServices(<Host mode="resume" />, f.services)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Resume' }))
    await screen.findByTestId('problem-panel')
    await user.click(screen.getByRole('button', { name: 'Resume' }))
    await waitFor(() => expect(f.all('billing.resume')).toHaveLength(2))
    const [a, b] = f.all('billing.resume').map((x) => x.args[1])
    expect(b).toBe(a)
  })
  it('a refusal ("already active") is shown calmly', async () => {
    renderWithServices(<Host mode="resume" />, fakeServices({ 'billing.resume': fail({ status: 409, code: 'SUBSCRIPTION_NOT_LAPSED' }) }).services)
    await userEvent.click(screen.getByRole('button', { name: 'Resume' }))
    expect(await screen.findByText('Your subscription is already active.')).toBeInTheDocument()
  })
})

const row = (over: Record<string, unknown> = {}) => ({ at: '2026-03-04T10:00:00Z', fromStatus: 'trialing', toStatus: 'active', fromPlan: 'starter', toPlan: 'pro', fromSeats: 5, toSeats: 10, cause: 'conversion', actor: 'owner@acme.test', ...over })

describe('HistoryPage', () => {
  it('lists each change with from → to for status, plan and seats, the cause and who did it', async () => {
    renderWithServices(<HistoryPage />, fakeServices({ 'billing.listHistory': { items: [row()] } }).services)
    const tr = (await screen.findAllByRole('row'))[1]!
    const cells = within(tr).getAllByRole('cell')
    expect(cells[1]).toHaveTextContent('trialing → Active')
    expect(cells[2]).toHaveTextContent('starter → pro')
    expect(cells[3]).toHaveTextContent('5 → 10')
    expect(cells[4]).toHaveTextContent('Upgrade')
    expect(cells[5]).toHaveTextContent('owner@acme.test')
  })
  it('falls back to the raw value for an unknown cause or status, and "—" for what is missing', async () => {
    renderWithServices(<HistoryPage />, fakeServices({ 'billing.listHistory': { items: [{ at: '', toStatus: 'brand_new', cause: 'mystery' }] } }).services)
    const cells = within((await screen.findAllByRole('row'))[1]!).getAllByRole('cell')
    expect(cells[0]).toHaveTextContent('—')
    expect(cells[1]).toHaveTextContent('— → brand_new')
    expect(cells[2]).toHaveTextContent('— → —')
    expect(cells[4]).toHaveTextContent('mystery')
    expect(cells[5]).toHaveTextContent('—')
  })
  it('shows zero seats as 0, not as missing', async () => {
    renderWithServices(<HistoryPage />, fakeServices({ 'billing.listHistory': { items: [row({ fromSeats: 0, toSeats: 0 })] } }).services)
    expect(within((await screen.findAllByRole('row'))[1]!).getAllByRole('cell')[3]).toHaveTextContent('0 → 0')
  })
  it('an empty history says so, with no table', async () => {
    renderWithServices(<HistoryPage />, fakeServices({ 'billing.listHistory': { items: [] } }).services)
    expect(await screen.findByText('Nothing to show yet.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })
  it('"Load more" follows the server cursor and appends; it disappears on the last page', async () => {
    const f = fakeServices({ 'billing.listHistory': (c?: string) => (c ? { items: [row({ cause: 'renewal' })] } : { items: [row()], nextCursor: 'c2' }) })
    renderWithServices(<HistoryPage />, f.services)
    await screen.findByText('Upgrade')
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await screen.findByText('Renewal')
    expect(f.all('billing.listHistory').map((c) => c.args[0])).toEqual([undefined, 'c2'])
    expect(screen.getAllByRole('row')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })
  it('a failed load shows the message with retry, not an empty table', async () => {
    let n = 0
    const f = fakeServices({ 'billing.listHistory': () => (++n === 1 ? fail({ status: 503, code: 'DB_UNAVAILABLE' }) : { items: [row()] }) })
    renderWithServices(<HistoryPage />, f.services)
    expect(await screen.findByTestId('problem-panel')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('table')).toBeInTheDocument()
  })
})

void fireEvent
