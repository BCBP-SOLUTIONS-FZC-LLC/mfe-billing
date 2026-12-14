// Server state (LLD §9.1, §13). Keys carry the tenant id so one tenant's data can never show for another.
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useReadOnly, useSessionContext } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { isApiFailure, type AppError } from '../../../shared/domain/errors'
import type { Page } from '../../domain/types'
import { useServices } from './services'

export const useTenantId = (): string => useSessionContext()?.tenantId ?? ''
export { useReadOnly }

export function asAppError(e: unknown): AppError | undefined {
  return isApiFailure(e) ? e.app : undefined
}

export function useSubscription() {
  const { billing } = useServices()
  const tid = useTenantId()
  return useQuery({ queryKey: ['subscription', tid], queryFn: () => billing.getSubscription(), staleTime: 0, enabled: !!tid, refetchOnWindowFocus: true })
}
export function useEntitlements(o: { fresh?: boolean } = {}) {
  const { entitlements } = useServices()
  const tid = useTenantId()
  return useQuery({
    queryKey: ['entitlements', tid],
    // TanStack Query forbids undefined data, so "no snapshot yet" travels as null and is turned back into undefined below.
    queryFn: async () => (await entitlements.get(o.fresh ? { fresh: true } : undefined)) ?? null,
    select: (d) => d ?? undefined,
    staleTime: 60_000,
    enabled: !!tid,
    // 404 NOT_FOUND (no snapshot yet) comes back as undefined: ask again every 10 s, six times (spec §5.1).
    refetchInterval: (q) => (q.state.data === null && q.state.dataUpdateCount < 6 ? 10_000 : false),
  })
}
export function useUsage(o: { poll?: boolean } = {}) {
  const { usage } = useServices()
  const tid = useTenantId()
  return useQuery({ queryKey: ['usage', tid], queryFn: () => usage.get(), staleTime: 30_000, enabled: !!tid, ...(o.poll ? { refetchInterval: 5000 } : {}) })
}
export function useSeatUsage(o: { poll?: boolean } = {}) {
  const { iam } = useServices()
  const tid = useTenantId()
  return useQuery({ queryKey: ['seatUsage', tid], queryFn: () => iam.getSeatUsage(), staleTime: 0, enabled: !!tid, ...(o.poll ? { refetchInterval: 3000 } : {}) })
}
export function useTenantInfo() {
  const { iam } = useServices()
  const tid = useTenantId()
  return useQuery({ queryKey: ['tenant', tid], queryFn: () => iam.getTenant(), staleTime: 60_000, enabled: !!tid })
}
export function usePaymentMethods(enabled = true) {
  const { billing } = useServices()
  const tid = useTenantId()
  return useQuery({ queryKey: ['paymentMethods', tid], queryFn: () => billing.listPaymentMethods(), staleTime: 5 * 60_000, enabled: !!tid && enabled, refetchOnWindowFocus: false })
}
export function useContact() {
  const { billing } = useServices()
  const tid = useTenantId()
  return useQuery({ queryKey: ['contact', tid], queryFn: () => billing.getContact(), staleTime: 60_000, enabled: !!tid })
}
export function useTokenPacks() {
  const { billing } = useServices()
  const tid = useTenantId()
  return useQuery({ queryKey: ['tokenPacks', tid], queryFn: () => billing.getTokenPacks(), staleTime: 60_000, enabled: !!tid })
}

function useCursorList<T>(key: readonly unknown[], load: (cursor?: string) => Promise<Page<T>>, enabled = true) {
  return useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => load(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (p) => p.nextCursor,
    staleTime: 60_000,
    enabled,
  })
}
export function useInvoices(filters: { status?: string; kind?: string }) {
  const { billing } = useServices()
  const tid = useTenantId()
  return useCursorList(['invoices', tid, filters], (cursor) => billing.listInvoices({ ...filters, ...(cursor ? { cursor } : {}) }), !!tid)
}
export function useHistory() {
  const { billing } = useServices()
  const tid = useTenantId()
  return useCursorList(['history', tid], (c) => billing.listHistory(c), !!tid)
}
export function useSeatPurchases() {
  const { billing } = useServices()
  const tid = useTenantId()
  return useCursorList(['seatPurchases', tid], (c) => billing.listSeatPurchases(c), !!tid)
}
export function useAddonPurchases() {
  const { billing } = useServices()
  const tid = useTenantId()
  return useCursorList(['addonPurchases', tid], (c) => billing.listAddonPurchases(c), !!tid)
}

/** After any Billing mutation (spec §8.3). */
export function invalidateBilling(qc: QueryClient, tid: string, extra: readonly string[] = []) {
  for (const k of ['subscription', ...extra]) void qc.invalidateQueries({ queryKey: [k, tid] })
}

export { useMutation, useQueryClient }
