// Return from a provider-hosted page (F7, spec §6): the query is read once against a closed enum, shown
// as a state, then cleared with `replace` so a reload does not repeat the message (COM-UX-16).
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useRefreshSessionContext } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../../shared/lib/i18n'
import { POLL_PLANS } from '../../../shared/domain/pollPlans'
import { startPolling } from '../../../shared/lib/polling'
import { readResume } from '../../../shared/lib/resume'
import { useServices } from '../features/services'
import { useQueryClient, useTenantId } from '../features/queries'
import { PurchaseTracker } from './PurchaseTracker'

export type ReturnKind = 'checkout.success' | 'checkout.cancelled' | 'reactivation.success' | 'reactivation.cancelled' | 'payment_method.updated' | 'payment_method.cancelled'
const ALLOWED: Readonly<Record<string, readonly string[]>> = { checkout: ['success', 'cancelled'], reactivation: ['success', 'cancelled'], payment_method: ['updated', 'cancelled'] }

/** Pure: the one return state in a query string, or undefined. Anything else is ignored. */
export function parseReturn(search: string): ReturnKind | undefined {
  const p = new URLSearchParams(search)
  for (const [k, values] of Object.entries(ALLOWED)) {
    const v = p.get(k)
    if (v && values.includes(v)) return `${k}.${v}` as ReturnKind
  }
  return undefined
}

export function ReturnHandler({ onConverted }: { onConverted?: () => void }) {
  const t = useMsg()
  const loc = useLocation()
  const navigate = useNavigate()
  const { billing } = useServices()
  const qc = useQueryClient()
  const tid = useTenantId()
  const refresh = useRefreshSessionContext()
  // Read once, at mount, from the closed enum; the effect below only clears the query.
  const [kind] = useState<ReturnKind | undefined>(() => parseReturn(loc.search))
  const [resume] = useState(() => readResume())
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    if (parseReturn(loc.search)) navigate({ pathname: loc.pathname, search: '' }, { replace: true })
  }, [loc.search, loc.pathname, navigate])

  useEffect(() => {
    if (!kind) return
    if (kind === 'checkout.success' || kind === 'reactivation.success') {
      const plan = kind === 'checkout.success' ? POLL_PLANS.conversionDone : POLL_PLANS.reactivationDone
      const h = startPolling(plan, async () => {
        const s = await billing.getSubscription()
        void qc.invalidateQueries({ queryKey: ['subscription', tid] })
        if (s.status !== 'active') return false
        await refresh()
        void qc.invalidateQueries({ queryKey: ['entitlements', tid] })
        if (kind === 'checkout.success') onConverted?.()
        return true
      }, { onGiveUp: () => setSlow(true) })
      return () => h.stop()
    }
    if (kind === 'payment_method.updated') {
      const h = startPolling(POLL_PLANS.newDefaultCard, async () => {
        const m = await billing.listPaymentMethods()
        void qc.invalidateQueries({ queryKey: ['paymentMethods', tid] })
        return m.items.some((c) => c.isDefault)
      })
      return () => h.stop()
    }
  }, [kind, billing, qc, tid, refresh, onConverted])

  if (!kind && resume) return <div className="p-4"><PurchaseTracker kind={resume.kind} purchaseId={resume.purchaseId} /></div>
  if (!kind) return null
  return (
    <div role="status" className="alert alert-info alert-soft m-4" data-testid="return-state">
      {t(`return.${kind}`)} {slow && t('return.slow')}
    </div>
  )
}
