import { NavLink, Outlet, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { navigate } from '@bcbp-solutions-fzc-llc/frontend-sdk/nav'
import { useQuery } from '@tanstack/react-query'
import { useMsg } from '../../../shared/lib/i18n'
import { isUuid } from '../../domain/rules'
import { useOps } from '../features/ops'
import { TenantContext } from '../features/tenant'
import type { TenantRef } from '../../infrastructure/api/ops'

/** Header (name, slug, plan, IAM status) from router state or IAM O-8; writes are disabled when the tenant cannot be identified. */
export function TenantShell() {
  const t = useMsg()
  const ops = useOps()
  const { tenantId = '' } = useParams()
  const [sp] = useSearchParams()
  const slug = sp.get('slug') ?? ''
  const loc = useLocation()
  const fromState = (loc.state as { tenant?: TenantRef } | null)?.tenant
  const valid = isUuid(tenantId)
  // The query function never returns undefined: an unknown tenant is null.
  const q = useQuery({ queryKey: ['op', 'tenant', tenantId, slug], queryFn: async () => (await ops.directory.find(slug, tenantId)) ?? null, enabled: valid && !fromState && slug !== '', staleTime: 5 * 60_000 })
  const tenant = fromState ?? q.data ?? undefined
  if (!valid) return <p role="alert" className="p-4">{t('op.badTenantId')}</p>
  const qs = slug ? `?slug=${encodeURIComponent(slug)}` : ''
  const tab = (to: string, label: string) => <NavLink key={to} to={`${to}${qs}`} className={({ isActive }) => `tab ${isActive ? 'tab-active' : ''}`}>{label}</NavLink>
  return (
    <TenantContext.Provider value={{ tenantId, tenant, writesEnabled: tenant !== undefined }}>
      <header className="space-y-2 pb-4">
        <h1 className="text-xl font-semibold text-aura-text">{tenant?.name ?? tenantId}</h1>
        <p className="text-sm">{tenant?.slug && <code>{tenant.slug}</code>} {tenant?.plan && <span className="badge ml-2">{tenant.plan}</span>} {tenant?.status && <span className="badge badge-outline ml-1">{tenant.status}</span>} <code className="ml-2 text-xs">{tenantId}</code></p>
        {!tenant && <p role="alert" className="alert alert-warning alert-soft">{t('op.tenantUnidentified')}</p>}
        <p className="text-sm">
          <button type="button" className="link" onClick={() => navigate('operator', `/operator/tenants/${tenantId}/flags`)}>{t('op.iamFlags')}</button> ·{' '}
          <button type="button" className="link" onClick={() => navigate('operator', `/operator/tenants/${tenantId}/owner`)}>{t('op.iamOwner')}</button>
        </p>
        <nav role="tablist" className="tabs tabs-border" aria-label={t('op.tenantTabs')}>
          {tab(`/tenants/${tenantId}/subscription`, t('op.tab.subscription'))}
          {tab(`/tenants/${tenantId}/invoices`, t('op.tab.invoices'))}
          {tab(`/tenants/${tenantId}/entitlements`, t('op.tab.entitlements'))}
          {tab(`/tenants/${tenantId}/add-ons`, t('op.tab.addons'))}
          {tab(`/tenants/${tenantId}/usage`, t('op.tab.usage'))}
        </nav>
      </header>
      <Outlet />
    </TenantContext.Provider>
  )
}
