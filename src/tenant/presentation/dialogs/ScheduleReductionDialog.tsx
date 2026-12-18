import { useRef, useState } from 'react'
import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../../shared/lib/i18n'
import { Dialog } from '../../../shared/presentation/components/Dialog'
import { ProblemPanel } from '../../../shared/presentation/components/ProblemPanel'
import { intentKeys } from '../../../shared/domain/idempotency'
import type { ScheduledReduction, Subscription } from '../../domain/types'
import { useServices } from '../features/services'
import { invalidateBilling, useQueryClient, useTenantId } from '../features/queries'
import { useCommand } from '../features/useCommand'

export function ScheduleReductionDialog({ open, onClose, sub }: { open: boolean; onClose: () => void; sub: Subscription }) {
  const t = useMsg()
  const { locale } = useLocale()
  const { billing } = useServices()
  const qc = useQueryClient()
  const tid = useTenantId()
  const licensed = sub.licensedSeats ?? 1
  const [target, setTarget] = useState(Math.max(licensed - 1, 1))
  const [done, setDone] = useState<ScheduledReduction | undefined>()
  const keys = useRef(intentKeys())
  const cmd = useCommand()
  const valid = target >= 1 && target < licensed
  async function submit() {
    const r = await cmd.run(() => billing.scheduleReduction(target, keys.current.for(String(target))))
    if (r) {
      setDone(r)
      invalidateBilling(qc, tid)
    }
  }
  const eff = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(locale) : '')
  return (
    <Dialog title={t('reduction.title')} open={open} onClose={() => { setDone(undefined); keys.current.reset(); onClose() }}>
      {done ? (
        <div role="status" className="space-y-1">
          <p>{t('reduction.scheduled', { seats: done.targetSeats ?? target, date: eff(done.effectiveAt) })}</p>
          {done.seatsInUse !== null && done.seatsInUse !== undefined && <p>{t('reduction.inUse', { n: done.seatsInUse })}</p>}
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          <p>{t('reduction.rules', { date: eff(sub.currentPeriodEnd) })}</p>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-aura-text">
            <span className="text-sm font-medium text-aura-text">{t('reduction.target')}</span>
            <input type="number" className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" min={1} max={licensed - 1} value={target} onChange={(e) => setTarget(Number(e.target.value))} aria-invalid={!valid} />
          </label>
          {!valid && <p className="text-status-error text-sm">{t('errors.TARGET_NOT_BELOW_CURRENT')}</p>}
          {cmd.error && <ProblemPanel error={cmd.error} context="seats" />}
          <button type="submit" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-[var(--shell-danger-bg,#c71d58)] px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" disabled={!valid || cmd.busy}>{t('reduction.confirm')}</button>
        </form>
      )}
    </Dialog>
  )
}
