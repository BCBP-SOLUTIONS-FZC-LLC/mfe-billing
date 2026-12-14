// What to resume after a provider redirect (spec §7.6): a purchase id in session storage, never in a URL.
import { storage } from '@bcbp-solutions-fzc-llc/frontend-sdk/storage'

export interface ResumeToken {
  readonly kind: 'seats' | 'addon'
  readonly purchaseId: string
}
const KEY = 'resume'
const store = () => storage('billing', { area: 'session' })
export const saveResume = (t: ResumeToken) => store().set(KEY, t)
export const readResume = (): ResumeToken | undefined => {
  const v = store().get<ResumeToken>(KEY)
  return v && typeof v.purchaseId === 'string' && (v.kind === 'seats' || v.kind === 'addon') ? v : undefined
}
export const clearResume = () => store().remove(KEY)
