// Operator rules (LLD §8.3, spec COM-UX-14, §2.9). Pure.
export const REASON_MIN = 10
export const REASON_MAX = 1000
export const validReason = (s: string): boolean => {
  const n = s.trim().length
  return n >= REASON_MIN && n <= REASON_MAX
}

/** Money and provider actions need a fresh step-up (spec §5.11, COM-FE-Q13). One line per action. */
export const STEP_UP_ACTIONS: ReadonlySet<string> = new Set([
  'conversion.stub', 'conversion.reverse', 'saga.refund', 'saga.close_refunded',
  'invoice.adjustment', 'invoice.refund', 'invoice.disposition',
  'pricebook.price', 'pricebook.pack',
  'certification.review',
])
export const requiresStepUp = (action: string): boolean => STEP_UP_ACTIONS.has(action)

const ADDON_REFUND = ['billing_error', 'duplicate_charge', 'fraud'] as const
const ALL_REFUND = ['billing_error', 'duplicate_charge', 'fraud', 'goodwill', 'other'] as const
/** Add-on invoices: only the first three categories (422 ADDON_REFUND_CATEGORY otherwise). */
export const refundCategories = (invoiceKind: string | undefined): readonly string[] => (invoiceKind && /addon|token/.test(invoiceKind) ? ADDON_REFUND : ALL_REFUND)

/** B-O8: a confirmed conversion can be reversed within 7 days. */
export function canReverse(saga: { state?: string; confirmedAt?: string } | undefined, now = Date.now()): boolean {
  if (!saga || saga.state !== 'confirmed' || !saga.confirmedAt) return false
  return now - new Date(saga.confirmedAt).getTime() <= 7 * 86_400_000
}

/** ENT-O1: null (unlimited) is never allowed for api_rate_limit_rps; otherwise 0 < v <= 2^53-1. */
export function limitOverrideValid(key: string, v: number | null): boolean {
  if (v === null) return key !== 'api_rate_limit_rps'
  return Number.isSafeInteger(v) && v > 0
}

export const isUuid = (s: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
export const monthValid = (s: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(s)

/** A file name from the server, safe to save as: [A-Za-z0-9._-] only. */
export const safeFilename = (raw: string | undefined, fallback: string): string => {
  const cleaned = (raw ?? '').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '')
  return cleaned === '' ? fallback : cleaned.slice(0, 100)
}
