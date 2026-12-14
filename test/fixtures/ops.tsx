// A fake `Ops` for the operator pages: every method records its call and returns a canned value, so a page test
// asserts what the page asked the server to do (tenant, reason, key, amounts) without mocking each route.
// The real adapters are covered by test/contract; here the subject is the page.
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'
import { NsProvider } from '../../src/shared/lib/i18n'
import { ApiFailure, type AppError } from '../../src/shared/domain/errors'
import type { Ops, TenantRef } from '../../src/operator/infrastructure/api/ops'
import { OperatorProviders } from '../../src/operator/app/providers/OperatorProviders'
import { TenantContext } from '../../src/operator/presentation/features/tenant'
import { platformNow } from './platform'

export const TID = '22222222-2222-4222-8222-222222222222'
export const ACME: TenantRef = { id: TID, name: 'Acme Corp', slug: 'acme', plan: 'pro', status: 'active' }
/** A field label may be followed by its hint inside the same <label>, so match on the start of it. */
const labelRe = (text: string): RegExp => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
export const label = labelRe
export const REASON = 'Customer asked by ticket 4411'

export interface Call { readonly path: string; readonly args: readonly unknown[] }
type Canned = unknown | ((...args: never[]) => unknown)

const LISTS = ['entitlements.listOverrides', 'entitlements.listTrialOverrides', 'entitlements.listAddons', 'entitlements.drawdowns', 'entitlements.listPlans']
export const fail = (o: Partial<AppError>) => new ApiFailure({ code: 'X', status: 500, fields: [], ext: {}, source: 'billing', ...o })

/** `over` maps 'group.method' to a value, a function of the call's arguments, or an Error to reject with. */
export function fakeOps(over: Record<string, Canned> = {}) {
  const calls: Call[] = []
  const node = (path: string): unknown =>
    new Proxy(() => undefined, {
      get: (_t, k) => (typeof k === 'string' ? node(path ? `${path}.${k}` : k) : undefined),
      apply: (_t, _this, args: unknown[]) => {
        calls.push({ path, args })
        const o = path in over ? over[path] : LISTS.includes(path) ? [] : {}
        const v = typeof o === 'function' ? (o as (...a: unknown[]) => unknown)(...args) : o
        return v instanceof Error ? Promise.reject(v) : Promise.resolve(v)
      },
    })
  return {
    ops: node('') as Ops,
    calls,
    all: (path: string) => calls.filter((c) => c.path === path),
    last: (path: string) => calls.filter((c) => c.path === path).at(-1),
  }
}

interface RenderOpts { route?: string; tenant?: TenantRef | undefined; platform?: boolean }
/** Renders an operator page inside the SDK test platform, a router, the operator providers and (for tenant pages) a tenant context. */
export function renderOp(ui: ReactElement, ops: Ops, o: RenderOpts = {}) {
  const { Wrapper } = platformNow()
  const tenant = 'tenant' in o ? o.tenant : ACME
  const body = o.platform ? ui : <TenantContext.Provider value={{ tenantId: TID, tenant, writesEnabled: tenant !== undefined }}>{ui}</TenantContext.Provider>
  return render(
    <MemoryRouter initialEntries={[o.route ?? '/']}>
      <Wrapper>
        <NsProvider ns="billing-operator">
          <OperatorProviders ops={ops}>{body}</OperatorProviders>
        </NsProvider>
      </Wrapper>
    </MemoryRouter>,
  )
}

/** Opens the dialog behind `button`, fills fields by label, types the reason and presses the confirm button. */
export async function act(button: string | RegExp, fields: Record<string, string> = {}, o: { reason?: string; confirm: string | RegExp; typed?: Record<string, string> }) {
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: button }))
  const dlg = await screen.findByRole('dialog')
  for (const [name, value] of Object.entries(fields)) {
    const el = within(dlg).getByLabelText(labelRe(name))
    if (el instanceof HTMLSelectElement) await user.selectOptions(el, value)
    else if (el instanceof HTMLInputElement && el.type === 'checkbox') { if ((value === 'true') !== el.checked) await user.click(el) }
    else { await user.clear(el); await user.type(el, value) }
  }
  for (const [name, value] of Object.entries(o.typed ?? {})) await user.type(within(dlg).getByLabelText(labelRe(name)), value)
  await user.type(within(dlg).getByLabelText(/^Reason/), o.reason ?? REASON)
  await user.click(within(dlg).getByRole('button', { name: o.confirm }))
  return { user, dlg }
}
