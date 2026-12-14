// Reads whatever the SDK throws into the one AppError vocabulary (domain/errors.ts). The SDK parses the
// response (ProblemError, NetworkError, TimeoutError); gateway denies and IAM's own format arrive in
// `extensions` or as legacy `code`/`error` members. `detail` is never the main message.
import { AbortedError, NetworkError, TimeoutError, isProblemError } from '@bcbp-solutions-fzc-llc/frontend-sdk/problem'
import { canonicalCode, type AppError, type ErrorSource, type FieldError } from '../../domain/errors'

const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined)

export function toAppError(e: unknown, source: ErrorSource = 'unknown'): AppError {
  if (e instanceof AbortedError) return { code: 'ABORTED', status: 0, fields: [], ext: {}, source }
  if (e instanceof TimeoutError) return { code: 'REQUEST_TIMEOUT', status: 0, fields: [], ext: {}, source }
  if (e instanceof NetworkError) return { code: 'NETWORK_ERROR', status: 0, fields: [], ext: {}, source }
  if (isProblemError(e)) {
    const ext = (e.extensions ?? {}) as Record<string, unknown>
    const raw = str(e.errorCode) ?? str(ext.code) ?? str(ext.error)
    const vf = e.validationErrors ?? ext.errors
    const fields: FieldError[] = Array.isArray(vf)
      ? vf.flatMap((f: unknown) => {
          const o = f as Record<string, unknown>
          const field = str(o.field)
          const message = str(o.message)
          return field && message ? [{ field, message, ...(str(o.code) ? { code: str(o.code) as string } : {}) }] : []
        })
      : []
    return {
      code: canonicalCode(raw, e.status),
      status: e.status,
      ...(e.traceId ? { traceId: e.traceId } : {}),
      ...(typeof ext.retryAfterSeconds === 'number' ? { retryAfterSeconds: ext.retryAfterSeconds } : {}),
      fields,
      ext,
      source,
    }
  }
  return { code: 'UNKNOWN', status: 0, fields: [], ext: {}, source }
}
