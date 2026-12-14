// Three services spell the same idea three ways (spec §9.3). Everything is mapped to one vocabulary here;
// no component branches on the service. Codes are compared case-insensitively.
export type ErrorSource = 'billing' | 'entitlements' | 'usage' | 'gateway' | 'iam' | 'unknown'

export interface FieldError {
  readonly field: string
  readonly message: string
  readonly code?: string
}

export interface AppError {
  readonly code: string
  readonly status: number
  readonly traceId?: string
  readonly retryAfterSeconds?: number
  readonly fields: readonly FieldError[]
  readonly ext: Readonly<Record<string, unknown>>
  readonly source: ErrorSource
}

const ALIASES: Readonly<Record<string, string>> = {
  INSUFFICIENT_PERMISSION: 'FORBIDDEN',
  INSUFFICIENT_ROLE: 'FORBIDDEN',
  DB_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  DATABASE_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  VALIDATION_ERROR: 'VALIDATION',
  VALIDATION_FAILED: 'VALIDATION',
}

export function canonicalCode(raw: string | undefined, status: number): string {
  const up = (raw ?? '').trim().toUpperCase()
  if (up === '') return status === 404 ? 'NOT_FOUND' : status >= 500 ? 'DEPENDENCY_UNAVAILABLE' : 'UNKNOWN'
  return ALIASES[up] ?? up
}

/** Billing and Entitlements/Usage name the same two feature states differently; the UI treats a 404 on a switched route as "off". */
export const isFeatureOff = (e: AppError): boolean => e.status === 404 && e.code === 'ROUTE_NOT_FOUND'

/** A purchase or write that ended without a known outcome: never say "failed" or "nothing was charged" (spec §9.5). */
export const isUnknownOutcome = (e: AppError): boolean => e.status === 0 || (e.status >= 500 && e.code !== 'PROVIDER_UNAVAILABLE' && e.code !== 'PROVIDER_NOT_ENABLED' && e.code !== 'IAM_UNAVAILABLE' && e.code !== 'ENTITLEMENTS_UNAVAILABLE') || e.code === 'REQUEST_TIMEOUT'

/** What an adapter throws: the SDK's error classes never leave infrastructure. */
export class ApiFailure extends Error {
  readonly app: AppError
  constructor(app: AppError) {
    super(app.code)
    this.app = app
  }
}
export const isApiFailure = (e: unknown): e is ApiFailure => e instanceof ApiFailure
