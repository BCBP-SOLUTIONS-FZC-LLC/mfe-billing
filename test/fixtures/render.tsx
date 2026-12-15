import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'
import { mockApi, mockProblem } from '@bcbp-solutions-fzc-llc/frontend-sdk/testing'
import { NsProvider } from '../../src/shared/lib/i18n'
import { TenantProviders } from '../../src/tenant/app/providers/TenantProviders'
import { platformNow, startPlatform, TENANT_ID } from './platform'

export { mockApi, mockProblem, startPlatform, TENANT_ID }
export const READ_ONLY = { tenantId: TENANT_ID, slug: 'acme', roles: ['tenant_owner'], readOnly: true } as never
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

export interface RenderOpts { route?: string }
/** Renders a tenant page inside the current SDK platform, a router and the real adapters (HTTP is mocked with mockApi). */
export function renderTenant(ui: ReactElement, o: RenderOpts = {}) {
  const platform = platformNow()
  return render(
    <MemoryRouter initialEntries={[o.route ?? '/billing']}>
      <platform.Wrapper>
        <NsProvider ns="billing"><TenantProviders>{ui}</TenantProviders></NsProvider>
      </platform.Wrapper>
    </MemoryRouter>,
  )
}
