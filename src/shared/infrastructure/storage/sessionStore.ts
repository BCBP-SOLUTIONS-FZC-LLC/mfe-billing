// SessionStore over the platform SDK's storage: namespaced per app and workspace, area `session`, and
// cleared on sign-out. The SDK refuses token-like keys.
import { storage } from '@bcbp-solutions-fzc-llc/frontend-sdk/storage'
import type { SessionStoreFactory } from '../../application/sessionStore'

export const createSessionStore: SessionStoreFactory = (ns) => {
  const s = () => storage(ns, { area: 'session' })
  return { get: (k) => s().get(k), set: (k, v) => s().set(k, v), remove: (k) => s().remove(k) }
}
