import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createApiClient, type ApiClient } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createOps, type Ops } from '../../infrastructure/api/ops'
import { OpsProvider } from '../../presentation/features/ops'

export const createQueryClient = (): QueryClient => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 0, gcTime: 5 * 60_000 }, mutations: { retry: false } } })

function lazyClient(): ApiClient {
  let c: ApiClient | undefined
  const real = () => (c ??= createApiClient({ mfe: 'billing-operator' }))
  return { get: (t, o) => real().get(t, o), post: (t, o) => real().post(t, o), put: (t, o) => real().put(t, o), patch: (t, o) => real().patch(t, o), delete: (t, o) => real().delete(t, o), stream: (m, t, o) => real().stream(m, t, o) }
}

export function OperatorProviders({ children, ops }: { children: ReactNode; ops?: Ops }) {
  const own = useMemo(() => createOps(lazyClient()), [])
  const [qc] = useState(createQueryClient)
  useEffect(() => () => qc.clear(), [qc])
  return (
    <QueryClientProvider client={qc}>
      <OpsProvider ops={ops ?? own}>{children}</OpsProvider>
    </QueryClientProvider>
  )
}
