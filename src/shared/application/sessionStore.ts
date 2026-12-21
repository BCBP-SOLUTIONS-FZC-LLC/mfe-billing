// Per-tab session storage as the app sees it (Frontend Architecture Constitution: presentation never touches
// browser storage). A resume token across a provider redirect, the operator's remembered ids and an action
// dialog's draft are kept through this port. The infrastructure layer implements it over the platform SDK's
// namespaced `storage()` (cleared on sign-out); each remote's App wires it. Until then, and in tests that do
// not wire it, it is an in-memory map, so no component needs to know where the values live.
export interface SessionStore {
  get<T>(key: string): T | undefined
  set(key: string, value: unknown): void
  remove(key: string): void
}
/** `billing` (tenant) or `billing-operator`: the SDK namespace the values are kept under. */
export type SessionNamespace = 'billing' | 'billing-operator'
export type SessionStoreFactory = (ns: SessionNamespace) => SessionStore

const memories = new Map<SessionNamespace, Map<string, unknown>>()
const inMemory: SessionStoreFactory = (ns) => {
  const m = memories.get(ns) ?? new Map<string, unknown>()
  memories.set(ns, m)
  return { get: <T,>(k: string) => m.get(k) as T | undefined, set: (k, v) => void m.set(k, v), remove: (k) => void m.delete(k) }
}

let factory: SessionStoreFactory = inMemory
/** The composition root (each remote's App) calls this once. */
export const setSessionStoreFactory = (f: SessionStoreFactory): void => { factory = f }
export const sessionStore = (ns: SessionNamespace): SessionStore => factory(ns)
