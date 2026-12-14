import type { AppError } from '../domain/errors'

/** i18n key (under `errors.`) and params for an error; never the server's `detail` (spec §7.14). */
export function errorMessage(e: AppError, context?: string): { key: string; params: Record<string, string | number> } {
  const params: Record<string, string | number> = {}
  for (const [k, v] of Object.entries(e.ext)) if (typeof v === 'string' || typeof v === 'number') params[k] = v
  const code = e.code
  const candidates = [
    context && code === 'ADDON_NOT_ELIGIBLE' && typeof e.ext.ineligible_reason === 'string' ? `errors.${code}.${e.ext.ineligible_reason}` : undefined,
    context ? `errors.${code}.${context}` : undefined,
    `errors.${code}`,
  ].filter((x): x is string => !!x)
  return { key: candidates[0] ?? 'errors.UNKNOWN', params: { ...params, candidates: candidates.join('|') } }
}

/** Picks the first candidate present in the catalogue. `has` is the translator's "is this key defined" test. */
export function pickKey(e: AppError, has: (k: string) => boolean, context?: string): { key: string; params: Record<string, string | number> } {
  const { params } = errorMessage(e, context)
  const list = String(params.candidates ?? '').split('|').filter(Boolean)
  const key = list.find(has) ?? (e.status >= 500 || e.status === 0 ? 'errors.UNAVAILABLE' : 'errors.UNKNOWN')
  const { candidates: _c, ...rest } = params
  void _c
  return { key, params: rest }
}
