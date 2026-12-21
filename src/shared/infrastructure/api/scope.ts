import type { ApiClient, ApiResponse, RequestOptions } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import { toAppError } from './problem'
import { ApiFailure, isApiFailure, type ErrorSource } from '../../domain/errors'
import { failureOutcome, telemetry } from '../../application/telemetry'
import type { IdempotencyKey } from '../../domain/idempotency'

export { ApiFailure, isApiFailure }

export interface Http {
  get<T>(template: `/${string}`, o?: RequestOptions): Promise<ApiResponse<T>>
  post<T>(template: `/${string}`, o?: RequestOptions & { key?: IdempotencyKey }): Promise<ApiResponse<T>>
  put<T>(template: `/${string}`, o?: RequestOptions & { key?: IdempotencyKey }): Promise<ApiResponse<T>>
  patch<T>(template: `/${string}`, o?: RequestOptions & { key?: IdempotencyKey }): Promise<ApiResponse<T>>
  delete<T>(template: `/${string}`, o?: RequestOptions & { key?: IdempotencyKey }): Promise<ApiResponse<T>>
}

/**
 * Wraps the SDK client: failures become ApiFailure(AppError); the Idempotency-Key is passed through the
 * SDK's own option (one key per logical call, reused across its retries).
 */
export function makeHttp(client: ApiClient, source: ErrorSource): Http {
  const run = async <T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', f: () => Promise<ApiResponse<T>>): Promise<ApiResponse<T>> => {
    const started = performance.now()
    const finish = (outcome: 'success' | 'failure' | 'error') => {
      telemetry().apiCallFinished({ source, method, outcome, seconds: (performance.now() - started) / 1000 })
    }
    try {
      const r = await f()
      finish('success')
      return r
    } catch (e) {
      const app = toAppError(e, source)
      const outcome = failureOutcome(app.status)
      finish(outcome)
      // Bounded facts only: the service, the verb, the status and the canonical code. No route, id or body.
      telemetry().log(outcome === 'error' ? 'warn' : 'debug', 'billing api call failed', { source, method, status: app.status, code: app.code, ...(app.traceId ? { trace_id: app.traceId } : {}) })
      throw new ApiFailure(app)
    }
  }
  const withKey = (o?: RequestOptions & { key?: IdempotencyKey }): RequestOptions | undefined => {
    if (!o) return undefined
    const { key, ...rest } = o
    return key ? { ...rest, idempotencyKey: key } : rest
  }
  return {
    get: (t, o) => run('GET', () => client.get(t, o)),
    post: (t, o) => run('POST', () => client.post(t, withKey(o))),
    put: (t, o) => run('PUT', () => client.put(t, withKey(o))),
    patch: (t, o) => run('PATCH', () => client.patch(t, withKey(o))),
    delete: (t, o) => run('DELETE', () => client.delete(t, withKey(o))),
  }
}
