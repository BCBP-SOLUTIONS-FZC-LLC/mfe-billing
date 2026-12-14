import { useRef, useState } from 'react'
import { useMsg } from '../../../shared/lib/i18n'
import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { Dialog } from '../../../shared/presentation/components/Dialog'
import { ProblemPanel } from '../../../shared/presentation/components/ProblemPanel'
import { intentKeys } from '../../../shared/domain/idempotency'
import type { Subscription } from '../../domain/types'
import { useServices } from '../features/services'
import { invalidateBilling, useQueryClient, useTenantId } from '../features/queries'
import { useCommand } from '../features/useCommand'

const REASONS = ['too_expensive', 'missing_features', 'switching_vendor', 'no_longer_needed', 'other'] as const

export function CancelResumeDialogs({ mode, onClose, sub }: { mode: 'cancel' | 'resume' | undefined; onClose: () => void; sub: Subscription }) {
  const t = useMsg()
  const { locale } = useLocale()
  const { billing } = useServices()
  const qc = useQueryClient()
  const tid = useTenantId()
  const [reason, setReason] = useState('')
  const [comment, setComment] = useState('')
  const cmd = useCommand()
  const keys = useRef(intentKeys())
  const end = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString(locale) : ''
  const rv = sub.recordVersion ?? 0

  async function submit() {
    const ok = await cmd.run(async () => {
      // One key per intent: the same while the input is unchanged, so a retry after an unknown outcome reuses it.
      if (mode === 'cancel') await billing.cancel({ recordVersion: rv, reason, ...(comment ? { comment } : {}) }, keys.current.for(`cancel:${rv}:${reason}:${comment}`))
      else await billing.resume({ recordVersion: rv }, keys.current.for(`resume:${rv}`))
      return true
    })
    if (ok) {
      keys.current.reset()
      invalidateBilling(qc, tid, ['entitlements'])
      onClose()
    }
  }
  return (
    <Dialog title={mode === 'cancel' ? t('cancel.title') : t('resume.title')} open={mode !== undefined} onClose={onClose}>
      {mode === 'cancel' ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          <p>{t('cancel.consequence', { date: end })}</p>
          {(sub.pendingPlanChange || sub.scheduledReduction) && <p className="text-sm">{t('cancel.alsoCancels')}</p>}
          <label className="flex flex-col gap-1.5 text-sm font-medium text-aura-text">
            <span className="text-sm font-medium text-aura-text">{t('cancel.reason')}</span>
            <select className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" required value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="" disabled>{t('cancel.chooseReason')}</option>
              {REASONS.map((r) => <option key={r} value={r}>{t(`cancel.reason.${r}`)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-aura-text">
            <span className="text-sm font-medium text-aura-text">{t('cancel.comment')}</span>
            <textarea className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
          </label>
          {cmd.error && <ProblemPanel error={cmd.error} />}
          <button type="submit" className="btn btn-error" disabled={!reason || cmd.busy}>{t('cancel.confirm')}</button>
        </form>
      ) : (
        <div className="space-y-3">
          <p>{t('resume.text', { date: end })}</p>
          {cmd.error && <ProblemPanel error={cmd.error} />}
          <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" disabled={cmd.busy} onClick={() => void submit()}>{t('resume.confirm')}</button>
        </div>
      )}
    </Dialog>
  )
}
