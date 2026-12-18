// The mount's providers: one QueryClient (cleared on unmount, so a signed-out user's billing data never
// outlives the remote) and the services for the session's tenant, unless a test supplies its own.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useSessionContext } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { createApiClient, type ApiClient } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ServicesProvider } from '../../presentation/features/services'
import type { Services } from '../../application/ports'
import { createServices } from '../../infrastructure/api/adapters'

export function createQueryClient(): QueryClient {
  // SDK GET/PUT/DELETE already retry; mutations are never retried (an explicit user retry reuses its key).
  return new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 0, gcTime: 5 * 60_000 }, mutations: { retry: false } } })
}

/** An ApiClient made on first use: createApiClient reads the runtime config, loaded before the first call, not before import. */
function lazyClient(): ApiClient {
  let c: ApiClient | undefined
  const real = () => (c ??= createApiClient({ mfe: 'billing' }))
  return { get: (t, o) => real().get(t, o), post: (t, o) => real().post(t, o), put: (t, o) => real().put(t, o), patch: (t, o) => real().patch(t, o), delete: (t, o) => real().delete(t, o), stream: (m, t, o) => real().stream(m, t, o) }
}

export function TenantProviders({ children, services, client }: { children: ReactNode; services?: Services; client?: QueryClient }) {
  const tenantId = useSessionContext()?.tenantId
  const own = useMemo(
    () => createServices({ client: lazyClient(), tenantId: () => { if (!tenantId) throw new Error('session not loaded'); return tenantId } }),
    [tenantId],
  )
  const [qc] = useState(() => client ?? createQueryClient())
  useEffect(() => () => qc.clear(), [qc])
  return (
    <QueryClientProvider client={qc}>
      <ServicesProvider services={services ?? own}>{children}</ServicesProvider>
    </QueryClientProvider>
  )
}
