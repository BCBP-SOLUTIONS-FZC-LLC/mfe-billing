import { useEffect, useRef, useState } from 'react'
import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../../shared/lib/i18n'
import { Dialog } from '../../../shared/presentation/components/Dialog'
import { PreviewConfirm } from '../../../shared/presentation/components/PreviewConfirm'
import { ProblemPanel } from '../../../shared/presentation/components/ProblemPanel'
import { Money } from '../../../shared/presentation/components/Money'
import { formatMoney } from '../../../shared/domain/money'
import { intentKeys } from '../../../shared/domain/idempotency'
import { clampBuySeats } from '../../domain/rules'
import type { Purchase, SeatPreview } from '../../domain/types'
import { PurchaseTracker } from '../components/PurchaseTracker'
import { useServices } from '../features/services'
import { useCommand } from '../features/useCommand'

export function BuySeatsDialog({ open, onClose, licensed, initial = 1, hostedAllowList }: { open: boolean; onClose: () => void; licensed: number; initial?: number; hostedAllowList?: readonly string[] }) {
  const t = useMsg()
  const { locale } = useLocale()
  const { billing } = useServices()
  const [n, setN] = useState(clampBuySeats(initial, licensed))
  const [preview, setPreview] = useState<SeatPreview | undefined>()
  const [changed, setChanged] = useState<string | undefined>()
  const [tracked, setTracked] = useState<Purchase | undefined>()
  const keys = useRef(intentKeys())
  const load = useCommand()
  const buy = useCommand()

  async function fetchPreview(refreshing = false) {
    const p = await load.run(() => billing.previewSeats(n))
    if (!p) return
    setChanged(refreshing && preview && p.amountDueNow.amountMinor !== preview.amountDueNow.amountMinor ? t('preview.amountChanged', { amount: formatMoney(p.amountDueNow, locale) }) : undefined)
    setPreview(p)
  }
  useEffect(() => {
    // The preview follows the requested count; a changed count is a new intent (fetch on open, async setState).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) void fetchPreview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, n])

  async function confirm() {
    if (!preview) return
    const key = keys.current.for(`${n}:${preview.previewId}`)
    const r = await buy.run(() => billing.buySeats({ add: n, previewId: preview.previewId }, key))
    if (r) setTracked(r.purchase)
  }
  const stale = buy.error && (buy.error.code === 'PREVIEW_STALE' || buy.error.code === 'PREVIEW_EXPIRED')
  // SEAT_PURCHASE_IN_PROGRESS: follow the purchase that is already open instead of starting another.
  const openId = buy.error?.code === 'SEAT_PURCHASE_IN_PROGRESS' ? String(buy.error.ext.purchase_id ?? '') : ''
  const close = () => { setTracked(undefined); setPreview(undefined); keys.current.reset(); buy.clear(); onClose() }

  return (
    <Dialog title={t('seats.buyTitle')} open={open} onClose={close}>
      {tracked || openId ? (
        <PurchaseTracker kind="seats" purchaseId={tracked?.id ?? openId} {...(tracked ? { initial: tracked } : {})} seatsAfter={tracked?.seatsAfter ?? preview?.seatsAfter ?? licensed + n} {...(hostedAllowList ? { hostedAllowList } : {})} />
      ) : (
        <>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-aura-text">
            <span className="text-sm font-medium text-aura-text">{t('seats.howMany')}</span>
            <input type="number" min={1} max={1000} className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" value={n} onChange={(e) => setN(clampBuySeats(Number(e.target.value), licensed))} />
          </label>
          {load.error && <ProblemPanel error={load.error} context="seats" onRetry={() => void fetchPreview()} />}
          {preview && (
            <PreviewConfirm
              {...(preview.expiresAt ? { expiresAt: preview.expiresAt } : {})}
              confirmLabel={t('seats.confirmPay', { amount: formatMoney(preview.amountDueNow, locale) })}
              busy={buy.busy}
              onConfirm={() => void confirm()}
              onRefresh={() => void fetchPreview(true)}
              {...(changed ? { changedNotice: changed } : {})}
            >
              <p>{t('seats.seatsBeforeAfter', { before: preview.seatsBefore, after: preview.seatsAfter })}</p>
              <p>{t('seats.dueNow')} <Money value={preview.amountDueNow} /></p>
              {preview.deferredAmount && preview.deferredAmount.amountMinor > 0 && <p>{t('seats.deferred', { amount: formatMoney(preview.deferredAmount, locale) })}</p>}
              {preview.nextRenewalAmount && <p>{t('seats.nextRenewal')} <Money value={preview.nextRenewalAmount} /></p>}
            </PreviewConfirm>
          )}
          {buy.error && !stale && !openId && (buy.unknownOutcome ? <p role="alert" className="alert alert-warning">{t('purchase.unknownOutcome')}</p> : <ProblemPanel error={buy.error} context="seats" />)}
          {stale && (
            <div role="alert" className="alert alert-warning alert-soft">
              <span>{t('preview.stale')}</span>
              <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => { buy.clear(); void fetchPreview(true) }}>{t('preview.refresh')}</button>
            </div>
          )}
        </>
      )}
    </Dialog>
  )
}
