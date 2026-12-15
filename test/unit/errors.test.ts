import { describe, expect, it } from '@rstest/core'
import { NetworkError, ProblemError, TimeoutError } from '@bcbp-solutions-fzc-llc/frontend-sdk/problem'
import { canonicalCode, isFeatureOff, isUnknownOutcome, type AppError } from '../../src/shared/domain/errors'
import { toAppError } from '../../src/shared/infrastructure/api/problem'
import { pickKey } from '../../src/shared/lib/errorMessage'

const err = (o: Partial<AppError>): AppError => ({ code: 'X', status: 400, fields: [], ext: {}, source: 'billing', ...o })

describe('error vocabulary (spec §9.3)', () => {
  it.each([
    ['INSUFFICIENT_PERMISSION', 'FORBIDDEN'], ['insufficient_role', 'FORBIDDEN'], ['FORBIDDEN', 'FORBIDDEN'],
    ['DB_UNAVAILABLE', 'DEPENDENCY_UNAVAILABLE'], ['DATABASE_UNAVAILABLE', 'DEPENDENCY_UNAVAILABLE'],
    ['VALIDATION_ERROR', 'VALIDATION'], ['VALIDATION_FAILED', 'VALIDATION'], ['payment_declined', 'PAYMENT_DECLINED'],
  ])('maps %s to %s', (raw, want) => expect(canonicalCode(raw, 400)).toBe(want))
  it('falls back by status when there is no code', () => {
    expect(canonicalCode(undefined, 404)).toBe('NOT_FOUND')
    expect(canonicalCode('', 503)).toBe('DEPENDENCY_UNAVAILABLE')
  })
  it('knows a switched-off feature from a 404 ROUTE_NOT_FOUND only', () => {
    expect(isFeatureOff(err({ status: 404, code: 'ROUTE_NOT_FOUND' }))).toBe(true)
    expect(isFeatureOff(err({ status: 404, code: 'NOT_FOUND' }))).toBe(false)
    expect(isFeatureOff(err({ status: 403, code: 'ROUTE_NOT_FOUND' }))).toBe(false)
  })
  it('treats timeouts, network errors and plain 5xx as unknown outcome, but a refused provider call as known', () => {
    expect(isUnknownOutcome(err({ status: 0, code: 'REQUEST_TIMEOUT' }))).toBe(true)
    expect(isUnknownOutcome(err({ status: 0, code: 'NETWORK_ERROR' }))).toBe(true)
    expect(isUnknownOutcome(err({ status: 500, code: 'INTERNAL' }))).toBe(true)
    expect(isUnknownOutcome(err({ status: 503, code: 'PROVIDER_UNAVAILABLE' }))).toBe(false)
    expect(isUnknownOutcome(err({ status: 409, code: 'PREVIEW_STALE' }))).toBe(false)
  })
})

describe('toAppError', () => {
  it('reads errorCode, validationErrors, traceId and extensions from the SDK problem', () => {
    const p = new ProblemError({ type: 't', title: 'x', status: 422, errorCode: 'seats_below_in_use', traceId: 'tr1', validationErrors: [{ field: 'seats', message: 'too low' }], seats_in_use: 7 } as never)
    const e = toAppError(p, 'billing')
    expect(e.code).toBe('SEATS_BELOW_IN_USE')
    expect(e.status).toBe(422)
    expect(e.traceId).toBe('tr1')
    expect(e.fields).toEqual([{ field: 'seats', message: 'too low' }])
    expect(e.source).toBe('billing')
  })
  it('maps client-side failures to status 0 codes', () => {
    expect(toAppError(new TimeoutError(100, 'r1' as never) as never).code).toBe('REQUEST_TIMEOUT')
    expect(toAppError(new NetworkError('x') as never).code).toBe('NETWORK_ERROR')
    expect(toAppError(new Error('boom')).code).toBe('UNKNOWN')
  })
})

describe('message selection', () => {
  const has = (keys: string[]) => (k: string) => keys.includes(k)
  it('prefers the context-specific message, then the code, then a generic one; never uses detail', () => {
    const e = err({ code: 'ADDON_NOT_ELIGIBLE', ext: { ineligible_reason: 'owner_only' } })
    expect(pickKey(e, has(['errors.ADDON_NOT_ELIGIBLE.owner_only', 'errors.ADDON_NOT_ELIGIBLE']), 'addons').key).toBe('errors.ADDON_NOT_ELIGIBLE.owner_only')
    expect(pickKey(e, has(['errors.ADDON_NOT_ELIGIBLE']), 'addons').key).toBe('errors.ADDON_NOT_ELIGIBLE')
    expect(pickKey(err({ code: 'WHATEVER', status: 400 }), has([])).key).toBe('errors.UNKNOWN')
    expect(pickKey(err({ code: 'WHATEVER', status: 503 }), has([])).key).toBe('errors.UNAVAILABLE')
  })
})
