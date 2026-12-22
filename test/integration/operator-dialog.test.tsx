import { describe, expect, it } from '@rstest/core'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ActionDialog } from '../../src/operator/presentation/components/ActionDialog'
import { NsProvider } from '../../src/shared/lib/i18n'
import { ApiFailure, type AppError } from '../../src/shared/domain/errors'
import type { IdempotencyKey } from '../../src/shared/domain/idempotency'
import type { OperatorAction } from '../../src/operator/application/telemetry'
import { platformNow } from '../fixtures/platform'

const REASON = 'Customer asked by ticket 4411'
const fail = (o: Partial<AppError>) => new ApiFailure({ code: 'X', status: 500, fields: [], ext: {}, source: 'billing', ...o })

function open(run: (v: Record<string, string>, reason: string, key: IdempotencyKey) => Promise<unknown>, extra: { typedConfirm?: string; action?: OperatorAction } = {}) {
  const { Wrapper } = platformNow()
  return render(
    <MemoryRouter>
      <Wrapper>
        <NsProvider ns="billing-operator">
          <ActionDialog platform action={extra.action ?? 'usage.limitsync'} title="Do it" open onClose={() => undefined} fields={[{ name: 'n', label: 'Count', type: 'number', required: true }]} confirmLabel={(v) => `Apply ${v.n ?? ''}`} run={run} {...(extra.typedConfirm ? { typedConfirm: extra.typedConfirm } : {})} />
        </NsProvider>
      </Wrapper>
    </MemoryRouter>,
  )
}

describe('ActionDialog (COM-UX-14)', () => {
  it('keeps Save disabled until the reason is 10–1000 characters and required fields are filled', async () => {
    const user = userEvent.setup()
    open(async () => undefined)
    const save = await screen.findByRole('button', { name: /^Apply/ })
    expect(save).toBeDisabled()
    await user.type(screen.getByLabelText('Count'), '5')
    await user.type(screen.getByLabelText(/Reason/), 'too short')
    expect(save).toBeDisabled()
    await user.type(screen.getByLabelText(/Reason/), ' now long enough')
    expect(save).toBeEnabled()
  })
  it('says the change is recorded with the operator\'s name, and sends the trimmed reason with a key', async () => {
    const user = userEvent.setup()
    const seen: { reason: string; key: string }[] = []
    open(async (_v, reason, key) => { seen.push({ reason, key }) })
    await user.type(await screen.findByLabelText('Count'), '5')
    await user.type(screen.getByLabelText(/Reason/), `  ${REASON}  `)
    expect(screen.getByText('This is recorded with your name.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Apply 5' }))
    await waitFor(() => expect(seen).toHaveLength(1))
    expect(seen[0]?.reason).toBe(REASON)
    expect(seen[0]?.key).toMatch(/^[0-9a-f-]{36}$/)
    expect(await screen.findByText(/^Done\./)).toBeInTheDocument()
  })
  it('after an unknown outcome never resends by itself; "Try again" reuses the same key', async () => {
    const user = userEvent.setup()
    const keys: string[] = []
    let n = 0
    open(async (_v, _r, key) => { keys.push(key); if (++n === 1) throw fail({ status: 0, code: 'REQUEST_TIMEOUT' }) })
    await user.type(await screen.findByLabelText('Count'), '5')
    await user.type(screen.getByLabelText(/Reason/), REASON)
    await user.click(screen.getByRole('button', { name: 'Apply 5' }))
    expect(await screen.findByText(/could not confirm whether this was applied/i)).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 50))
    expect(keys).toHaveLength(1) // nothing was resent automatically
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(keys).toHaveLength(2))
    expect(keys[1]).toBe(keys[0])
  })
  it('a changed input is a new intent with a new key', async () => {
    const user = userEvent.setup()
    const keys: string[] = []
    open(async (_v, _r, key) => { keys.push(key); throw fail({ status: 409, code: 'PRICE_OVERLAP' }) })
    await user.type(await screen.findByLabelText('Count'), '5')
    await user.type(screen.getByLabelText(/Reason/), REASON)
    await user.click(screen.getByRole('button', { name: 'Apply 5' }))
    await waitFor(() => expect(keys).toHaveLength(1))
    await user.type(screen.getByLabelText('Count'), '6')
    await user.click(await screen.findByRole('button', { name: 'Apply 56' }))
    await waitFor(() => expect(keys).toHaveLength(2))
    expect(keys[1]).not.toBe(keys[0])
  })
  it('a typed confirmation must match exactly', async () => {
    const user = userEvent.setup()
    open(async () => undefined, { typedConfirm: 'PURGE' })
    await user.type(await screen.findByLabelText('Count'), '5')
    await user.type(screen.getByLabelText(/Reason/), REASON)
    const save = screen.getByRole('button', { name: 'Apply 5' })
    expect(save).toBeDisabled()
    await user.type(screen.getByLabelText(/Type PURGE/), 'purge')
    expect(save).toBeDisabled()
    await user.clear(screen.getByLabelText(/Type PURGE/))
    await user.type(screen.getByLabelText(/Type PURGE/), 'PURGE')
    expect(save).toBeEnabled()
  })
})
