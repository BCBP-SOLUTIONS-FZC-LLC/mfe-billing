// Follows one purchase to the end (LLD §12.1): processing → paid, activating → done. It never creates a
// purchase and never offers to pay again once confirmed (COM-UX-5).
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useMsg } from '../../../shared/lib/i18n'
import { tenantTelemetry } from '../../application/telemetry'
import type { SpanHandle } from '../../../shared/application/telemetry'
import { POLL_PLANS } from '../../../shared/domain/pollPlans'
import { startPolling } from '../../../shared/lib/polling'
import { newIdempotencyKey } from '../../../shared/domain/idempotency'
import { trackerState, TRACKER_TERMINAL, type Purchase, type PurchaseStatus } from '../../../shared/domain/purchase'
import { toHostedUrl, redirectToProvider } from '../../../shared/lib/hostedRedirect'
import { saveResume, clearResume } from '../../../shared/lib/resume'
import { activationDone } from '../../domain/rules'
import { useServices } from '../features/services'
import { useTenantId, asAppError } from '../features/queries'
import { ProblemPanel } from '../../../shared/presentation/components/ProblemPanel'
import type { AppError } from '../../../shared/domain/errors'
import { useFormat } from '../../../shared/presentation/format'

export interface TrackerProps {
  readonly kind: 'seats' | 'addon'
  readonly purchaseId: string
  readonly initial?: Purchase
  /** Seats: the count the purchase brings. Add-on: the token limit read BEFORE the purchase (L0). */
  readonly seatsAfter?: number
  readonly limitBefore?: number | null
  readonly hostedAllowList?: readonly string[]
  readonly onDone?: () => void
}

export function PurchaseTracker({ kind, purchaseId, initial, seatsAfter, limitBefore = null, hostedAllowList, onDone }: TrackerProps) {
  const t = useMsg()
  const f = useFormat()
  const { billing, iam, usage } = useServices()
  const tid = useTenantId()
  const qc = useQueryClient()
  const [purchase, setPurchase] = useState<Purchase | undefined>(initial)
  const [inForce, setInForce] = useState(false)
  const [gaveUp, setGaveUp] = useState<'terminal' | 'activation' | undefined>()
  const [error, setError] = useState<AppError | undefined>()
  const status: PurchaseStatus = purchase?.status ?? 'pending_payment'
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  })

  // 1. Follow the purchase until it is no longer pending.
  const followTerminal = status === 'pending_payment' || status === 'unknown'
  useEffect(() => {
    if (!followTerminal) return
    const h = startPolling(
      POLL_PLANS.purchaseTerminal,
      async () => {
        const p = kind === 'seats' ? await billing.getSeatPurchase(purchaseId) : await billing.getAddonPurchase(purchaseId)
        setPurchase(p)
        return p.status !== 'pending_payment' && p.status !== 'unknown'
      },
      { onGiveUp: () => setGaveUp('terminal') },
    )
    return () => h.stop()
  }, [followTerminal, kind, purchaseId, billing])

  // 2. Once confirmed, wait until the purchase is in force (spec §2.5).
  const confirmed = status === 'confirmed'
  useEffect(() => {
    if (!confirmed || inForce) return
    const plan = kind === 'seats' ? POLL_PLANS.seatsInForce : POLL_PLANS.addonInForce
    const watch = startPolling(
      plan,
      async () => {
      if (kind === 'seats') {
        const s = await iam.getSeatUsage()
        const ok = activationDone({ kind: 'seats', seatsAfter: seatsAfter ?? purchase?.seatsAfter ?? Infinity, licensedSeats: s.licensedSeats })
        if (ok) setInForce(true)
        return ok
      }
      const u = await usage.get()
      const ok = activationDone({ kind: 'addon', limitBefore, usage: u })
      if (ok) setInForce(true)
      return ok
      },
      { onGiveUp: () => setGaveUp('activation') },
    )
    return () => watch.stop()
  }, [confirmed, inForce, kind, iam, usage, seatsAfter, limitBefore, purchase?.seatsAfter])

  const state = trackerState({
    status,
    ...(purchase?.clientAction ? { clientAction: purchase.clientAction } : {}),
    inForce,
    elapsedMs: gaveUp ? POLL_PLANS.purchaseTerminal.budgetMs : 0,
    budgetMs: POLL_PLANS.purchaseTerminal.budgetMs,
    hostedPaymentAvailable: kind === 'addon',
  })

  // One purchase is counted once, when its tracker settles; the activation time from the moment it was confirmed.
  const confirmedAt = useRef<number | undefined>(undefined)
  const counted = useRef(false)
  const activation = useRef<SpanHandle | undefined>(undefined)
  useEffect(() => () => { activation.current?.end() }, [])
  useEffect(() => {
    if (state === 'paid_activating' && confirmedAt.current === undefined) {
      confirmedAt.current = performance.now()
      activation.current = tenantTelemetry().startSpan('billing.purchase.activation', { kind })
    }
    if (counted.current) return
    const outcome = state === 'done' ? 'success' : state === 'failed' || state === 'not_completed' || state === 'unsupported_3ds' ? 'failure' : state === 'paid_slow' || state === 'still_processing' ? 'error' : undefined
    if (!outcome) return
    counted.current = true
    activation.current?.setAttribute('outcome', outcome)
    activation.current?.end()
    activation.current = undefined
    tenantTelemetry().purchaseSettled({ kind, outcome, state })
    if (state === 'done' && confirmedAt.current !== undefined) tenantTelemetry().purchaseActivated({ kind, seconds: (performance.now() - confirmedAt.current) / 1000 })
  }, [state, kind])

  useEffect(() => {
    if (TRACKER_TERMINAL.includes(state) || state === 'paid_slow') {
      clearResume()
      for (const k of ['subscription', 'seatUsage', 'usage', 'entitlements', 'seatPurchases', 'addonPurchases', 'tokenPacks']) void qc.invalidateQueries({ queryKey: [k, tid] })
    }
    if (state === 'done') done.current?.()
  }, [state, qc, tid])

  async function continueToPayment() {
    try {
      const { paymentUrl } = await billing.createAddonPaymentSession(purchaseId, newIdempotencyKey())
      const url = toHostedUrl(paymentUrl, hostedAllowList)
      if (!url) return setError({ code: 'PROVIDER_UNAVAILABLE', status: 503, fields: [], ext: {}, source: 'billing' })
      saveResume({ kind, purchaseId })
      redirectToProvider(url)
    } catch (e) {
      setError(asAppError(e) ?? { code: 'UNKNOWN', status: 0, fields: [], ext: {}, source: 'unknown' })
    }
  }

  return (
    <div className="space-y-2" role="status" aria-live="polite" data-testid="purchase-tracker" data-state={state}>
      {state === 'processing' && <p>{t('tracker.processing')}</p>}
      {state === 'still_processing' && <p>{t('tracker.stillProcessing')}</p>}
      {state === 'paid_activating' && <p>{t('tracker.paidActivating')}</p>}
      {state === 'paid_slow' && <p>{t('tracker.paidSlow')}</p>}
      {state === 'done' && <p className="text-status-success">{kind === 'seats' ? t('tracker.doneSeats', { seats: seatsAfter ?? purchase?.seatsAfter ?? 0 }) : t('tracker.doneAddon', { tokens: f.number(purchase?.tokensTotal ?? 0) })}</p>}
      {state === 'failed' && <p className="text-status-error">{t('tracker.failed')}</p>}
      {state === 'not_completed' && <p>{t('tracker.notCompleted')}</p>}
      {state === 'unsupported_3ds' && <p>{t('tracker.unsupported3ds')}</p>}
      {state === 'needs_customer' && (
        <div className="space-y-2">
          <p>{t('tracker.needsCustomer')}</p>
          {kind === 'addon' && <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" onClick={() => void continueToPayment()}>{t('tracker.continuePayment')}</button>}
        </div>
      )}
      {error && <ProblemPanel error={error} />}
    </div>
  )
}
