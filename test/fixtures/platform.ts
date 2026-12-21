import { createTestPlatform } from '@bcbp-solutions-fzc-llc/frontend-sdk/testing'
import { registerMessages as registerTenant } from '../../src/tenant/messages'
import { registerMessages as registerOperator } from '../../src/operator/messages'
import { setSessionStoreFactory } from '../../src/shared/application/sessionStore'
import { createSessionStore } from '../../src/shared/infrastructure/storage/sessionStore'

type Grant = `${string}:${string}`
export type Grants = readonly Grant[]
export const OWNER: readonly Grant[] = ['read:billing', 'download:invoices', 'manage:subscription', 'change:plan', 'cancel:subscription', 'manage:payment-method']
export const ADMIN: readonly Grant[] = ['read:billing', 'download:invoices', 'manage:subscription']
export const TENANT_ID = '11111111-1111-4111-8111-111111111111'

let current: ReturnType<typeof createTestPlatform> | undefined
export const platformNow = () => {
  if (!current) throw new Error('startPlatform() has not run')
  return current
}

/** Starts a fresh SDK runtime. Calling it undoes any mockApi, so call it BEFORE mockApi. */
export function startPlatform(o: Parameters<typeof createTestPlatform>[0] = {}) {
  const platform = createTestPlatform({ permissions: OWNER, context: { tenantId: TENANT_ID, slug: 'acme', roles: ['tenant_owner'] } as never, ...o })
  registerTenant()
  registerOperator()
  // What each remote's App wires in production: session values live in the SDK's namespaced storage.
  setSessionStoreFactory(createSessionStore)
  current = platform
  return platform
}
