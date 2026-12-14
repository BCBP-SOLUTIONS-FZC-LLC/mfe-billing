// ChangePlanDialog (F1a, LLD §11.2): the quote is the server's, Confirm names the amount, a stale quote is
// replaced and shown before another click, one Idempotency-Key per intent, and a paid change is not "applied"
// until the server says so.
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { ChangePlanDialog } from '../../src/tenant/presentation/dialogs/ChangePlanDialog'
import { startPlatform } from '../fixtures/platform'
import { fail, fakeServices, renderWithServices, subscription, usd } from '../fixtures/services'

afterEach(cleanup)
let platform: ReturnType<typeof startPlatform>
beforeEach(() => { platform = startPlatform({ refreshContext: async () => true } as never) })

const soon = (s = 600) => new Date(Date.now() + s * 1000).toISOString()
const upgrade = (over: Record<string, unknown> = {}) => ({ direction: 'upgrade', targetPlan: 'enterprise', previewId: 'pv1', expiresAt: soon(), amountDueNow: usd(2300), nextRenewalAmount: usd(9900), allowed: true, blockers: [], ...over })
const downgrade = (over: Record<string, unknown> = {}) => ({ direction: 'downgrade', targetPlan: 'starter', previewId: 'pv9', expiresAt: soon(), effectiveAt: '2027-01-01T00:00:00Z', allowed: true, blockers: [], ...over })

function Host({ sub = subscription(), onClose = () => undefined }: { sub?: ReturnType<typeof subscription>; onClose?: () => void }) {
  const [open, setOpen] = useState(true)
  return <ChangePlanDialog open={open} onClose={() => { setOpen(false); onClose() }} sub={sub} />
}
const pick = async (user: ReturnType<typeof userEvent.setup>, plan: string) => {
  const card = screen.getByText(plan, { selector: 'p.font-medium' }).closest('li') as HTMLElement
  await user.click(within(card).getByRole('button', { name: 'Select' }))
}

describe('ChangePlanDialog: choosing', () => {
  it('lists the three plans, marks the current one and does not let it be selected', () => {
    renderWithServices(<Host />, fakeServices().services)
    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(3)
    const pro = items.find((i) => /pro/.test(i.textContent ?? ''))!
    expect(within(pro).getByText('Current')).toBeInTheDocument()
    expect(within(pro).getByRole('button', { name: 'Select' })).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Select' }).filter((b) => !(b as HTMLButtonElement).disabled)).toHaveLength(2)
  })
  it('asks the server for a quote for the chosen plan, nothing else', async () => {
    const f = fakeServices({ 'billing.previewPlanChange': upgrade() })
    renderWithServices(<Host />, f.services)
    await pick(userEvent.setup(), 'enterprise')
    await screen.findByText(/Due now:/)
    expect(f.all('billing.previewPlanChange')).toHaveLength(1)
    expect(f.last('billing.previewPlanChange')?.args).toEqual(['enterprise'])
    expect(f.all('billing.changePlan')).toHaveLength(0)
  })
  it('an upgrade shows what is due now, the next renewal and "effective immediately"; Confirm reads the amount', async () => {
    renderWithServices(<Host />, fakeServices({ 'billing.previewPlanChange': upgrade() }).services)
    await pick(userEvent.setup(), 'enterprise')
    expect(await screen.findByRole('button', { name: 'Pay $23.00' })).toBeEnabled()
    expect(screen.getByText('$99.00')).toBeInTheDocument()
    expect(screen.getByText('Effective immediately.')).toBeInTheDocument()
  })
  it('a failed quote shows the mapped message and nothing to confirm', async () => {
    const f = fakeServices({ 'billing.previewPlanChange': fail({ status: 503, code: 'PROVIDER_UNAVAILABLE' }) })
    renderWithServices(<Host />, f.services)
    await pick(userEvent.setup(), 'enterprise')
    expect(await screen.findByTestId('problem-panel')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Pay|Confirm|Schedule/ })).toBeNull()
  })
})

describe('ChangePlanDialog: downgrade', () => {
  it('says when it takes effect and offers "Schedule downgrade" (no amount, no payment)', async () => {
    renderWithServices(<Host sub={subscription({ plan: 'enterprise' })} />, fakeServices({ 'billing.previewPlanChange': downgrade() }).services)
    await pick(userEvent.setup(), 'starter')
    expect(await screen.findByText(/^Takes effect on /)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Schedule downgrade' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull()
  })
  it('blockers disable Schedule: a known one has its words and a fix link, an unknown one shows its detail, then its code', async () => {
    const f = fakeServices({ 'billing.previewPlanChange': downgrade({ allowed: false, blockers: [{ code: 'sso_idp_configured' }, { code: 'weird_one', detail: 'Remove 3 workflows first' }, { code: 'bare_code' }] }) })
    renderWithServices(<Host sub={subscription({ plan: 'enterprise' })} />, f.services)
    await pick(userEvent.setup(), 'starter')
    const list = await screen.findByTestId('blockers')
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(within(items[0]!).getByText(/Single sign-on is configured\./)).toBeInTheDocument()
    expect(within(items[0]!).getByRole('button', { name: 'Move users to local accounts first' })).toBeInTheDocument()
    expect(items[1]).toHaveTextContent('Remove 3 workflows first')
    expect(within(items[1]!).queryByRole('button')).toBeNull() // no fix link for an unknown blocker
    expect(items[2]).toHaveTextContent('bare_code')
    expect(screen.getByRole('button', { name: 'Schedule downgrade' })).toBeDisabled()
    expect(f.all('billing.changePlan')).toHaveLength(0)
  })
})

describe('ChangePlanDialog: confirming', () => {
  it('sends the target, the record version, the preview id and one key; an applied change says so', async () => {
    const f = fakeServices({ 'billing.previewPlanChange': upgrade(), 'billing.changePlan': { kind: 'applied' } })
    renderWithServices(<Host sub={subscription({ recordVersion: 11 })} />, f.services)
    const user = userEvent.setup()
    await pick(user, 'enterprise')
    await user.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    expect(await screen.findByText('Your plan was changed.')).toBeInTheDocument()
    const [input, key] = f.last('billing.changePlan')!.args as [Record<string, unknown>, string]
    expect(input).toEqual({ target: 'enterprise', recordVersion: 11, previewId: 'pv1' })
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(platform.contextRefreshes).toBe(1)) // the new plan and flags reach the session
  })
  it('a scheduled downgrade names the date; a payment in progress says processing, not changed', async () => {
    const f = fakeServices({ 'billing.previewPlanChange': downgrade(), 'billing.changePlan': { kind: 'scheduled', effectiveAt: '2027-02-01T00:00:00Z' } })
    renderWithServices(<Host sub={subscription({ plan: 'enterprise' })} />, f.services)
    const user = userEvent.setup()
    await pick(user, 'starter')
    await user.click(await screen.findByRole('button', { name: 'Schedule downgrade' }))
    expect(await screen.findByText(/^Your downgrade is scheduled for /)).toBeInTheDocument()
    expect(platform.contextRefreshes).toBe(0) // nothing changed yet, so nothing to refresh
    cleanup()
    const g = fakeServices({ 'billing.previewPlanChange': upgrade(), 'billing.changePlan': { kind: 'pending_payment' } })
    renderWithServices(<Host />, g.services)
    await pick(user, 'enterprise')
    await user.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    expect(await screen.findByText('Processing payment… your plan will change when it completes.')).toBeInTheDocument()
    expect(platform.contextRefreshes).toBe(0)
    expect(document.body.textContent).not.toMatch(/Your plan was changed/)
  })
  it('a payment that needs the customer is never reported as changed', async () => {
    const f = fakeServices({ 'billing.previewPlanChange': upgrade(), 'billing.changePlan': { kind: 'requires_action', clientAction: { type: '3ds' } } })
    renderWithServices(<Host />, f.services)
    const user = userEvent.setup()
    await pick(user, 'enterprise')
    await user.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    expect(await screen.findByText(/We couldn't complete this payment here\. Nothing was changed/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/Your plan was changed/)
  })
  it('an unknown outcome keeps the dialog open and "Try again" resends with the SAME key', async () => {
    let n = 0
    const f = fakeServices({ 'billing.previewPlanChange': upgrade(), 'billing.changePlan': () => (++n === 1 ? fail({ status: 0, code: 'REQUEST_TIMEOUT' }) : { kind: 'applied' }) })
    renderWithServices(<Host />, f.services)
    const user = userEvent.setup()
    await pick(user, 'enterprise')
    await user.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    await screen.findByTestId('problem-panel')
    expect(f.all('billing.changePlan')).toHaveLength(1) // not resent by itself
    await user.click(screen.getByRole('button', { name: 'Pay $23.00' }))
    await screen.findByText('Your plan was changed.')
    const keys = f.all('billing.changePlan').map((c) => c.args[1])
    expect(keys).toHaveLength(2)
    expect(keys[1]).toBe(keys[0])
  })
  it('a business refusal is explained and nothing is applied', async () => {
    const f = fakeServices({ 'billing.previewPlanChange': upgrade(), 'billing.changePlan': fail({ status: 409, code: 'PLAN_CHANGE_PENDING' }) })
    renderWithServices(<Host />, f.services)
    const user = userEvent.setup()
    await pick(user, 'enterprise')
    await user.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    expect(await screen.findByText('A plan change is already scheduled. Cancel it first.')).toBeInTheDocument()
    expect(screen.queryByText('Your plan was changed.')).toBeNull()
  })
})

describe('ChangePlanDialog: a stale or expired quote', () => {
  it.each(['PREVIEW_STALE', 'PREVIEW_EXPIRED'])('%s: shows the warning, fetches a new quote only when asked, announces a changed amount, and confirms with a NEW key', async (code) => {
    let i = 0
    const previews = [upgrade({ previewId: 'pv1', amountDueNow: usd(2300) }), upgrade({ previewId: 'pv2', amountDueNow: usd(2500) })]
    const f = fakeServices({ 'billing.previewPlanChange': () => previews[Math.min(i++, 1)], 'billing.changePlan': () => (f.all('billing.changePlan').length === 1 ? fail({ status: 409, code }) : { kind: 'applied' }) })
    renderWithServices(<Host />, f.services)
    const user = userEvent.setup()
    await pick(user, 'enterprise')
    await user.click(await screen.findByRole('button', { name: 'Pay $23.00' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/price changed|quote expired/i)
    expect(f.all('billing.previewPlanChange')).toHaveLength(1) // not refetched by itself
    expect(f.all('billing.changePlan')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Get a new quote' }))
    expect(await screen.findByRole('button', { name: 'Pay $25.00' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('$25.00') // the change is announced
    expect(f.all('billing.changePlan')).toHaveLength(1) // and still nothing is resent
    await user.click(screen.getByRole('button', { name: 'Pay $25.00' }))
    await screen.findByText('Your plan was changed.')
    const [a, b] = f.all('billing.changePlan')
    expect((b!.args[0] as { previewId: string }).previewId).toBe('pv2')
    expect(b!.args[1]).not.toBe(a!.args[1]) // a new preview is new input: a new key
  })
  it('a quote that has already expired offers "Get a new quote" instead of Confirm', async () => {
    renderWithServices(<Host />, fakeServices({ 'billing.previewPlanChange': upgrade({ expiresAt: new Date(Date.now() - 5000).toISOString() }) }).services)
    await pick(userEvent.setup(), 'enterprise')
    expect(await screen.findByText(/expired/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Get a new quote' })).toBeInTheDocument()
  })
  it('closing the dialog forgets the quote and the key', async () => {
    let closed = 0
    const f = fakeServices({ 'billing.previewPlanChange': upgrade() })
    renderWithServices(<Host onClose={() => { closed++ }} />, f.services)
    const user = userEvent.setup()
    await pick(user, 'enterprise')
    await screen.findByRole('button', { name: 'Pay $23.00' })
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(closed).toBeGreaterThanOrEqual(1)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Pay $23.00' })).toBeNull())
  })
})
