import type { ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { MFEErrorBoundary, useHasPermission, useRouteTemplate, useSessionContext } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { PageFrame } from '../../shared/presentation/components/PageFrame'
import { useMsg } from '../../shared/lib/i18n'
import { Skeleton } from '../../shared/presentation/components/ProblemPanel'
import { PlanPage } from '../presentation/pages/PlanPage'
import { UsagePage } from '../presentation/pages/UsagePage'
import { SeatsPage } from '../presentation/pages/SeatsPage'
import { InvoicesPage } from '../presentation/pages/InvoicesPage'
import { AddOnsPage } from '../presentation/pages/AddOnsPage'
import { HistoryPage } from '../presentation/pages/HistoryPage'
import { StartSubscriptionPage } from '../presentation/pages/StartSubscriptionPage'
import { ReturnHandler } from '../presentation/components/ReturnHandler'

/** The six tenant UI permissions (spec §4.5). Hints only: the server is authoritative. */
export type Permission = 'read:billing' | 'download:invoices' | 'manage:subscription' | 'change:plan' | 'cancel:subscription' | 'manage:payment-method'

function Guard({ permission, template, children }: { permission: Permission; template: `/${string}`; children: ReactNode }) {
  useRouteTemplate(template)
  const t = useMsg()
  const [action, resource] = permission.split(':') as [string, string]
  const allowed = useHasPermission(action, resource)
  const ctx = useSessionContext()
  const pathname = typeof window === 'undefined' ? '' : window.location.pathname
  if (!ctx) return <Skeleton />
  if (!allowed) return <p role="alert" className="p-4">{t('common.notPermitted')}</p>
  return <MFEErrorBoundary mfe="billing" resetKeys={[pathname]}>{children}</MFEErrorBoundary>
}

export function TenantRoutes({ hostedAllowList }: { hostedAllowList?: readonly string[] }) {
  const h = hostedAllowList ? { hostedAllowList } : {}
  return (
    <>
      <ReturnHandler />
      <PageFrame>
      <Routes>
        <Route path="billing">
          <Route index element={<Guard permission="read:billing" template="/t/:slug/billing"><PlanPage /></Guard>} />
          <Route path="upgrade" element={<Guard permission="change:plan" template="/t/:slug/billing/upgrade"><StartSubscriptionPage {...h} /></Guard>} />
          <Route path="usage" element={<Guard permission="read:billing" template="/t/:slug/billing/usage"><UsagePage /></Guard>} />
          <Route path="seats" element={<Guard permission="read:billing" template="/t/:slug/billing/seats"><SeatsPage /></Guard>} />
          <Route path="add-ons" element={<Guard permission="read:billing" template="/t/:slug/billing/add-ons"><AddOnsPage {...h} /></Guard>} />
          <Route path="invoices" element={<Guard permission="download:invoices" template="/t/:slug/billing/invoices"><InvoicesPage {...h} /></Guard>} />
          <Route path="history" element={<Guard permission="read:billing" template="/t/:slug/billing/history"><HistoryPage /></Guard>} />
          <Route path="*" element={<Navigate to="/billing" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/billing" replace />} />
      </Routes>
      </PageFrame>
    </>
  )
}

/** The workspace basename from a path: `/t/<slug>` or ''. */
export const workspaceBasename = (pathname: string): string => /^\/t\/[^/]+/.exec(pathname)?.[0] ?? ''
