import { Navigate, Route, Routes, useParams, useSearchParams } from 'react-router-dom'
import { MFEErrorBoundary, useHasPermission, useIsOperator } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import type { ReactNode } from 'react'
import { PageFrame } from '../../shared/presentation/components/PageFrame'
import { useMsg } from '../../shared/lib/i18n'
import { TenantShell } from '../presentation/components/TenantShell'
import { SubscriptionPage } from '../presentation/pages/SubscriptionPage'
import { InvoicesPage } from '../presentation/pages/InvoicesPage'
import { EntitlementsPage } from '../presentation/pages/EntitlementsPage'
import { AddOnsPage } from '../presentation/pages/AddOnsPage'
import { UsagePage } from '../presentation/pages/UsagePage'
import { ShortfallsPage } from '../presentation/pages/ShortfallsPage'
import { ReconciliationPage } from '../presentation/pages/ReconciliationPage'
import { PriceBookPage } from '../presentation/pages/PriceBookPage'
import { CertificationsPage } from '../presentation/pages/CertificationsPage'
import { ReportsPage } from '../presentation/pages/ReportsPage'

/** Operator hint only: the server authorises every route. Reads need read:platform; writes are gated per control by manage:platform. */
function Gate({ children }: { children: ReactNode }) {
  const t = useMsg()
  const op = useIsOperator()
  const read = useHasPermission('read', 'platform')
  if (!op || !read) return <p role="alert" className="p-4">{t('op.notOperator')}</p>
  return <MFEErrorBoundary mfe="billing-operator">{children}</MFEErrorBoundary>
}
function ToSubscription() {
  const { tenantId } = useParams()
  const [sp] = useSearchParams()
  return <Navigate to={`/tenants/${tenantId}/subscription${sp.toString() ? `?${sp}` : ''}`} replace />
}

export function OperatorRoutes() {
  return (
    <Gate>
      <PageFrame>
      <Routes>
        <Route path="tenants/:tenantId" element={<TenantShell />}>
          <Route index element={<ToSubscription />} />
          <Route path="subscription" element={<SubscriptionPage />} />
          <Route path="invoices" element={<InvoicesPage />} />
          <Route path="entitlements" element={<EntitlementsPage />} />
          <Route path="add-ons" element={<AddOnsPage />} />
          <Route path="usage" element={<UsagePage />} />
        </Route>
        <Route path="shortfalls" element={<ShortfallsPage />} />
        <Route path="reconciliation" element={<ReconciliationPage />} />
        <Route path="reconciliation/:service/:runId" element={<ReconciliationPage />} />
        <Route path="price-book" element={<PriceBookPage />} />
        <Route path="certifications" element={<CertificationsPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="*" element={<Navigate to="/shortfalls" replace />} />
      </Routes>
      </PageFrame>
    </Gate>
  )
}
