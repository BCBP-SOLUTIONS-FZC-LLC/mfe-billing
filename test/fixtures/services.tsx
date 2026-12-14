// A fake tenant `Services`: every port method records its call (arguments including the Idempotency-Key the
// page passed) and returns a canned value. The real adapters are covered by test/contract; with this the subject
// is the dialog or page, including "one key per intent", which the DOM fetch shim cannot show over HTTP.
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'
import { NsProvider } from '../../src/shared/lib/i18n'
import { money } from '../../src/shared/domain/money'
import type { Services } from '../../src/tenant/application/ports'
import type { Subscription } from '../../src/tenant/domain/types'
import { TenantProviders } from '../../src/tenant/app/providers/TenantProviders'
import { platformNow } from './platform'

export { fail } from './ops'
export interface Call { readonly path: string; readonly args: readonly unknown[] }
type Canned = unknown | ((...args: never[]) => unknown)

const DEFAULTS: Record<string, unknown> = {
  'billing.listHistory': { items: [] },
  'billing.listSeatPurchases': { items: [] },
  'billing.listAddonPurchases': { items: [] },
  'iam.getSeatUsage': { licensedSeats: 50, activeUsers: 40, pendingInvitations: 3 },
}

/** `over` maps 'group.method' to a value, a function of the call's arguments, or an Error to reject with. */
export function fakeServices(over: Record<string, Canned> = {}) {
  const calls: Call[] = []
  const node = (path: string): unknown =>
    new Proxy(() => undefined, {
      get: (_t, k) => (typeof k === 'string' ? node(path ? `${path}.${k}` : k) : undefined),
      apply: (_t, _this, args: unknown[]) => {
        calls.push({ path, args })
        const o = path in over ? over[path] : DEFAULTS[path] ?? {}
        const v = typeof o === 'function' ? (o as (...a: unknown[]) => unknown)(...args) : o
        return v instanceof Error ? Promise.reject(v) : Promise.resolve(v)
      },
    })
  return {
    services: node('') as Services,
    calls,
    all: (path: string) => calls.filter((c) => c.path === path),
    last: (path: string) => calls.filter((c) => c.path === path).at(-1),
  }
}

export const usd = (minor: number) => money(minor, 'USD')

/** A domain Subscription (not wire JSON), with sensible active defaults. */
export function subscription(over: Partial<Omit<Subscription, 'actions'>> & { actions?: readonly string[] } = {}): Subscription {
  const { actions, ...rest } = over
  return { status: 'active', trial: false, plan: 'pro', interval: 'month', licensedSeats: 50, autoRenew: true, openPurchases: [], collectionPaused: false, recordVersion: 7, currentPeriodEnd: '2027-01-01T00:00:00Z', actions: new Set((actions ?? ['change_plan', 'cancel', 'buy_seats', 'schedule_reduction']) as never), ...rest } as Subscription
}

export function renderWithServices(ui: ReactElement, services: Services, o: { route?: string } = {}) {
  const { Wrapper } = platformNow()
  return render(
    <MemoryRouter initialEntries={[o.route ?? '/billing']}>
      <Wrapper>
        <NsProvider ns="billing"><TenantProviders services={services}>{ui}</TenantProviders></NsProvider>
      </Wrapper>
    </MemoryRouter>,
  )
}
