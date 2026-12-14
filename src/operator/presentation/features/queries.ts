import { useQuery, useQueryClient } from '@tanstack/react-query'
import { isApiFailure, type AppError } from '../../../shared/domain/errors'
import { useOps } from './ops'
import { useTenant } from './tenant'

export function useOpsQuery<T>(key: readonly unknown[], fn: () => Promise<T>, o: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: ['op', ...key], queryFn: fn, staleTime: 0, retry: false, refetchOnWindowFocus: false, ...(o.enabled === false ? { enabled: false } : {}) })
}
export const failureOf = (e: unknown): AppError | undefined => (isApiFailure(e) ? e.app : undefined)
/** After an operator write: replace stale data by re-reading (write responses are not whole views). */
export function useRefresh(...prefix: readonly unknown[]) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ['op', ...prefix] })
}
export { useOps, useTenant }
