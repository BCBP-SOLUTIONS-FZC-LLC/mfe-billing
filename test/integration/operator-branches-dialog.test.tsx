// ActionDialog branches that the page tests never reach: a restored draft, a step-up redirect, fields of every
// type, a double submit, a write with no tenant, and an error that is not an ApiFailure.
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { storage } from '@bcbp-solutions-fzc-llc/frontend-sdk/storage'
import { ActionDialog, type ActionDialogProps } from '../../src/operator/presentation/components/ActionDialog'
import { TenantContext } from '../../src/operator/presentation/features/tenant'
import { NsProvider } from '../../src/shared/lib/i18n'
import { platformNow, startPlatform, TENANT_ID } from '../fixtures/platform'
import { ACME, REASON, TID } from '../fixtures/ops'

afterEach(cleanup)
beforeEach(() => { startPlatform(); sessionStorage.clear() })

const drafts = () => storage('billing-operator', { area: 'session' })
type Run = ActionDialogProps<unknown>['run']

function mount(o: Partial<ActionDialogProps<unknown>> & { run: Run }, ctx?: { tenant: typeof ACME | undefined; writesEnabled: boolean }) {
  const { Wrapper } = platformNow()
  const dlg = (
    <ActionDialog action="usage.limitsync" title="Do it" open onClose={() => undefined} fields={[{ name: 'n', label: 'Count', type: 'number', required: true }]} confirmLabel={(v) => `Apply ${v.n ?? ''}`} {...o} />
  )
  return render(
    <MemoryRouter>
      <Wrapper>
        <NsProvider ns="billing-operator">
          {ctx ? <TenantContext.Provider value={{ tenantId: TID, ...ctx }}>{dlg}</TenantContext.Provider> : dlg}
        </NsProvider>
      </Wrapper>
    </MemoryRouter>,
  )
}

describe('ActionDialog: a draft saved before a redirect', () => {
  it('is restored once into the fields and the reason, and then removed from storage', async () => {
    drafts().set('draft:usage.limitsync', { values: { n: '7' }, reason: REASON })
    const seen: { n?: string; reason: string }[] = []
    mount({ platform: true, run: async (v, reason) => { seen.push({ ...v, reason }) } })
    expect(await screen.findByLabelText('Count')).toHaveValue(7)
    expect(screen.getByLabelText(/^Reason/)).toHaveValue(REASON)
    expect(drafts().get('draft:usage.limitsync')).toBeUndefined()
    await userEvent.click(screen.getByRole('button', { name: 'Apply 7' }))
    await waitFor(() => expect(seen).toEqual([{ n: '7', reason: REASON }]))
  })
  it('a draft that lacks a field leaves that field blank in every field type, and each one can then be edited', async () => {
    drafts().set('draft:usage.limitsync', { values: {}, reason: '' })
    const seen: Record<string, string>[] = []
    mount({
      platform: true,
      fields: [
        { name: 'pick', label: 'Pick one', type: 'select' }, // no options and no initial value
        { name: 'note', label: 'Note', type: 'textarea' },
        { name: 'free', label: 'Free text' },
        { name: 'when', label: 'When', type: 'datetime-local' },
      ],
      confirmLabel: () => 'Go',
      run: async (v) => { seen.push({ ...v }) },
    })
    const user = userEvent.setup()
    const dlg = await screen.findByRole('dialog')
    for (const l of ['Pick one', 'Note', 'Free text']) expect(within(dlg).getByLabelText(l)).toHaveValue('')
    await user.type(within(dlg).getByLabelText('Note'), 'multi\nline')
    await user.type(within(dlg).getByLabelText('Free text'), 'abc')
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    await user.click(within(dlg).getByRole('button', { name: 'Go' }))
    await waitFor(() => expect(seen).toHaveLength(1))
    expect(seen[0]).toMatchObject({ note: 'multi\nline', free: 'abc' })
  })
})

describe('ActionDialog: fields', () => {
  it('a required field that a restored draft does not have keeps Save disabled until it is filled', async () => {
    drafts().set('draft:usage.limitsync', { values: { other: 'x' }, reason: REASON })
    const seen: Record<string, string>[] = []
    mount({ platform: true, fields: [{ name: 'must', label: 'Must have', required: true }], confirmLabel: () => 'Go', run: async (v) => { seen.push({ ...v }) } })
    const user = userEvent.setup()
    const go = await screen.findByRole('button', { name: 'Go' })
    expect(screen.getByLabelText(/^Reason/)).toHaveValue(REASON)
    expect(go).toBeDisabled()
    await user.type(screen.getByLabelText('Must have'), 'ok')
    expect(go).toBeEnabled()
    await user.click(go)
    await waitFor(() => expect(seen).toEqual([{ other: 'x', must: 'ok' }]))
  })
  it('a required checkbox does not hold Save back unticked, and sends the string "false"', async () => {
    const seen: Record<string, string>[] = []
    mount({ platform: true, fields: [{ name: 'flag', label: 'Be sure', type: 'checkbox', required: true }], confirmLabel: () => 'Go', run: async (v) => { seen.push({ ...v }) } })
    const user = userEvent.setup()
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('button', { name: 'Go' })).toBeDisabled() // the reason is still missing
    await user.type(within(dlg).getByLabelText(/^Reason/), REASON)
    expect(within(dlg).getByRole('button', { name: 'Go' })).toBeEnabled()
    await user.click(within(dlg).getByRole('button', { name: 'Go' }))
    await waitFor(() => expect(seen).toEqual([{ flag: 'false' }]))
  })
  it('a required text field of only spaces keeps Save disabled', async () => {
    mount({ platform: true, run: async () => undefined })
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Count'), '   ')
    await user.type(screen.getByLabelText(/^Reason/), REASON)
    expect(screen.getByRole('button', { name: /^Apply/ })).toBeDisabled()
  })
})

describe('ActionDialog: submit guards', () => {
  it('a submit while the form is not ready (no reason) never calls run', async () => {
    const calls: unknown[] = []
    mount({ platform: true, run: async (v) => { calls.push(v) } })
    await userEvent.type(await screen.findByLabelText('Count'), '5')
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!)
    await new Promise((r) => setTimeout(r, 30))
    expect(calls).toHaveLength(0)
    expect(screen.queryByText(/^Done\./)).toBeNull()
  })
  it('a second submit while the first is still running is ignored', async () => {
    let release: () => void = () => undefined
    const calls: unknown[] = []
    mount({ platform: true, run: (v) => { calls.push(v); return new Promise<void>((res) => { release = res }) } })
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Count'), '5')
    await user.type(screen.getByLabelText(/^Reason/), REASON)
    const form = screen.getByRole('dialog').querySelector('form')!
    fireEvent.submit(form)
    await waitFor(() => expect(calls).toHaveLength(1))
    fireEvent.submit(form)
    await new Promise((r) => setTimeout(r, 30))
    expect(calls).toHaveLength(1)
    release()
    expect(await screen.findByText(/^Done\./)).toBeInTheDocument()
  })
  it('an error that is not an ApiFailure is treated as an unknown outcome: no panel text from the error, and Try again', async () => {
    mount({ platform: true, run: async () => { throw new Error('socket hang up: secret internals') } })
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Count'), '5')
    await user.type(screen.getByLabelText(/^Reason/), REASON)
    await user.click(screen.getByRole('button', { name: 'Apply 5' }))
    expect(await screen.findByText(/could not confirm whether this was applied/i)).toBeInTheDocument()
    expect(screen.queryByText(/secret internals/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
  })
})

describe('ActionDialog: the tenant', () => {
  it('with no tenant context a tenant action cannot be saved and says why', async () => {
    const calls: unknown[] = []
    mount({ run: async (v) => { calls.push(v) } })
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Count'), '5')
    await user.type(screen.getByLabelText(/^Reason/), REASON)
    expect(screen.getByRole('alert')).toHaveTextContent('This tenant could not be identified, so changes are disabled.')
    expect(screen.getByRole('button', { name: 'Apply 5' })).toBeDisabled()
    expect(calls).toHaveLength(0)
  })
  it('names the tenant by name and slug, or by id alone when the directory did not know it', async () => {
    mount({ run: async () => undefined }, { tenant: ACME, writesEnabled: true })
    expect(await screen.findByTestId('dialog-tenant')).toHaveTextContent('Tenant: Acme Corp acme')
    cleanup()
    mount({ run: async () => undefined }, { tenant: undefined, writesEnabled: true })
    const line = await screen.findByTestId('dialog-tenant')
    expect(line).toHaveTextContent(`Tenant: ${TID}`)
    expect(line.querySelector('code')).toBeNull()
  })
  it('a tenant whose writes are disabled cannot be saved even with every field filled', async () => {
    mount({ run: async () => undefined }, { tenant: undefined, writesEnabled: false })
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Count'), '5')
    await user.type(screen.getByLabelText(/^Reason/), REASON)
    expect(screen.getByRole('button', { name: 'Apply 5' })).toBeDisabled()
  })
})

describe('ActionDialog: step-up (money and provider actions)', () => {
  const stale = () => startPlatform({
    user: { sub: 'op-1', name: 'Op', email: 'op@example.com', authTime: Math.floor(Date.now() / 1000) - 3600 } as never,
    context: { tenantId: TENANT_ID, slug: 'acme', roles: ['tenant_owner'], mfaFreshnessSeconds: 300 } as never,
  })
  it('a stale login on a step-up action saves the draft and reauthenticates instead of running', async () => {
    stale()
    const calls: unknown[] = []
    mount({ platform: true, action: 'invoice.adjustment', run: async (v) => { calls.push(v) } })
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Count'), '5')
    await user.type(screen.getByLabelText(/^Reason/), REASON)
    await user.click(screen.getByRole('button', { name: 'Apply 5' }))
    await waitFor(() => expect(drafts().get('draft:invoice.adjustment')).toEqual({ values: { n: '5' }, reason: REASON }))
    expect(calls).toHaveLength(0)
    expect(screen.queryByText(/^Done\./)).toBeNull()
  })
  it('after the redirect the same dialog opens with the draft, and a fresh login lets it through', async () => {
    drafts().set('draft:invoice.adjustment', { values: { n: '5' }, reason: REASON })
    startPlatform({ context: { tenantId: TENANT_ID, slug: 'acme', roles: ['tenant_owner'], mfaFreshnessSeconds: 300 } as never, user: { sub: 'op-1', name: 'Op', email: 'op@example.com', authTime: Math.floor(Date.now() / 1000) } as never })
    const calls: Record<string, string>[] = []
    mount({ platform: true, action: 'invoice.adjustment', run: async (v) => { calls.push({ ...v }) } })
    await userEvent.click(await screen.findByRole('button', { name: 'Apply 5' }))
    await waitFor(() => expect(calls).toEqual([{ n: '5' }]))
  })
  it('an action outside the step-up list runs even when the login is stale', async () => {
    stale()
    const calls: unknown[] = []
    mount({ platform: true, action: 'usage.limitsync', run: async (v) => { calls.push(v) } })
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Count'), '5')
    await user.type(screen.getByLabelText(/^Reason/), REASON)
    await user.click(screen.getByRole('button', { name: 'Apply 5' }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(drafts().get('draft:usage.limitsync')).toBeUndefined()
  })
})
