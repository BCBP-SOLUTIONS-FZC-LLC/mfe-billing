import type { ApiClient, ApiResponse, RequestOptions } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import { toAppError } from './problem'
import { ApiFailure, isApiFailure, type ErrorSource } from '../../domain/errors'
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
  const run = async <T>(f: () => Promise<ApiResponse<T>>): Promise<ApiResponse<T>> => {
    try {
      return await f()
    } catch (e) {
      throw new ApiFailure(toAppError(e, source))
    }
  }
  const withKey = (o?: RequestOptions & { key?: IdempotencyKey }): RequestOptions | undefined => {
    if (!o) return undefined
    const { key, ...rest } = o
    return key ? { ...rest, idempotencyKey: key } : rest
  }
  return {
    get: (t, o) => run(() => client.get(t, o)),
    post: (t, o) => run(() => client.post(t, withKey(o))),
    put: (t, o) => run(() => client.put(t, withKey(o))),
    patch: (t, o) => run(() => client.patch(t, withKey(o))),
    delete: (t, o) => run(() => client.delete(t, withKey(o))),
  }
}
