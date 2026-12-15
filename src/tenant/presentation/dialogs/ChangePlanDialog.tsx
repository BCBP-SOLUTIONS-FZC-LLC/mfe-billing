import { useRef, useState } from 'react'
import { useLocale, useRefreshSessionContext } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { navigate } from '@bcbp-solutions-fzc-llc/frontend-sdk/nav'
import { useMsg } from '../../../shared/lib/i18n'
import { Dialog } from '../../../shared/presentation/components/Dialog'
import { Money } from '../../../shared/presentation/components/Money'
import { PreviewConfirm } from '../../../shared/presentation/components/PreviewConfirm'
import { ProblemPanel } from '../../../shared/presentation/components/ProblemPanel'
import { formatMoney } from '../../../shared/domain/money'
import { intentKeys } from '../../../shared/domain/idempotency'
import { planDirection } from '../../domain/rules'
import { PLAN_CATALOGUE } from '../../domain/planCatalogue'
import type { PlanChangeOutcome, PlanChangePreview, Subscription } from '../../domain/types'
import { useServices } from '../features/services'
import { invalidateBilling, useQueryClient, useTenantId } from '../features/queries'
import { useCommand } from '../features/useCommand'

// Fix-it links for downgrade blockers (COM-UX-11). An unknown blocker shows its text with no link.
const FIXES: Readonly<Record<string, { path: string; key: string }>> = { sso_idp_configured: { path: '/admin/settings/sso', key: 'changePlan.fix.sso' } }

export function ChangePlanDialog({ open, onClose, sub }: { open: boolean; onClose: () => void; sub: Subscription }) {
  const t = useMsg()
  const { locale } = useLocale()
  const { billing } = useServices()
  const qc = useQueryClient()
  const tid = useTenantId()
  const refresh = useRefreshSessionContext()
  const [target, setTarget] = useState<string | undefined>()
  const [preview, setPreview] = useState<PlanChangePreview | undefined>()
  const [changed, setChanged] = useState<string | undefined>()
  const [outcome, setOutcome] = useState<PlanChangeOutcome | undefined>()
  const keys = useRef(intentKeys())
  const load = useCommand()
  const commit = useCommand()

  async function pick(plan: string, refreshing = false) {
    setTarget(plan)
    setOutcome(undefined)
    const p = await load.run(() => billing.previewPlanChange(plan))
    if (!p) return
    if (refreshing && preview?.amountDueNow && p.amountDueNow && p.amountDueNow.amountMinor !== preview.amountDueNow.amountMinor) setChanged(t('preview.amountChanged', { amount: formatMoney(p.amountDueNow, locale) }))
    else setChanged(undefined)
    setPreview(p)
  }
  async function confirm() {
    if (!preview || !target) return
    // Same input (target + preview) => same key; a new preview is new input.
    const key = keys.current.for(`${target}:${preview.previewId ?? ''}`)
    const r = await commit.run(() => billing.changePlan({ target, recordVersion: sub.recordVersion ?? 0, ...(preview.previewId ? { previewId: preview.previewId } : {}) }, key))
    if (!r) {
      // PREVIEW_STALE / PREVIEW_EXPIRED: fetch a new preview and show the new amount before confirming again.
      return
    }
    setOutcome(r)
    invalidateBilling(qc, tid, ['entitlements'])
    if (r.kind === 'applied') {
      await refresh() // new plan and flags in the session
      void qc.invalidateQueries({ queryKey: ['entitlements', tid] })
    }
  }
  const staleErr = commit.error && (commit.error.code === 'PREVIEW_STALE' || commit.error.code === 'PREVIEW_EXPIRED')
  const close = () => { setTarget(undefined); setPreview(undefined); setOutcome(undefined); keys.current.reset(); commit.clear(); onClose() }
  const price = (p: string) => PLAN_CATALOGUE[p]

  return (
    <Dialog title={t('changePlan.title')} open={open} onClose={close}>
      {outcome ? (
        <div role="status" className="space-y-2">
          <p>{outcome.kind === 'applied' ? t('changePlan.applied') : outcome.kind === 'scheduled' ? t('changePlan.scheduled', { date: outcome.effectiveAt ? new Date(outcome.effectiveAt).toLocaleDateString(locale) : '' }) : outcome.kind === 'pending_payment' ? t('changePlan.pending') : t('changePlan.unsupported3ds')}</p>
        </div>
      ) : (
        <>
          <ul className="grid grid-cols-3 gap-2" aria-label={t('changePlan.plans')}>
            {Object.keys(PLAN_CATALOGUE).map((p) => (
              <li key={p} className="card border p-3 space-y-1">
                <p className="font-medium capitalize">{p}{p === sub.plan && <span className="badge ml-2">{t('changePlan.current')}</span>}</p>
                {price(p)?.summaryKey && <p className="text-sm">{t(price(p)?.summaryKey as string)}</p>}
                <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" disabled={p === sub.plan || planDirection(sub.plan, p) === 'same' || load.busy} onClick={() => void pick(p)}>{t('changePlan.select')}</button>
              </li>
            ))}
          </ul>
          {load.error && <ProblemPanel error={load.error} context="changePlan" />}
          {preview && (
            <PreviewConfirm
              {...(preview.expiresAt ? { expiresAt: preview.expiresAt } : {})}
              confirmLabel={preview.direction === 'downgrade' ? t('changePlan.confirmDowngrade') : preview.amountDueNow ? t('changePlan.confirmPay', { amount: formatMoney(preview.amountDueNow, locale) }) : t('changePlan.confirm')}
              disabled={!preview.allowed}
              busy={commit.busy}
              onConfirm={() => void confirm()}
              onRefresh={() => target && void pick(target, true)}
              {...(changed ? { changedNotice: changed } : {})}
            >
              {preview.direction === 'downgrade' ? (
                <div className="space-y-2">
                  <p>{t('changePlan.takesEffect', { date: preview.effectiveAt ? new Date(preview.effectiveAt).toLocaleDateString(locale) : '' })}</p>
                  {preview.blockers.length > 0 && (
                    <ul className="list-disc pl-5" data-testid="blockers">
                      {preview.blockers.map((b) => (
                        <li key={b.code}>
                          {t(`changePlan.blocker.${b.code}`) !== `changePlan.blocker.${b.code}` ? t(`changePlan.blocker.${b.code}`) : (b.detail ?? b.code)}
                          {FIXES[b.code] && <> <button type="button" className="link" onClick={() => navigate('admin', FIXES[b.code]?.path ?? '/')}>{t(FIXES[b.code]?.key ?? '')}</button></>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <div className="space-y-1">
                  <p>{t('changePlan.dueNow')} <Money value={preview.amountDueNow} /></p>
                  <p>{t('changePlan.nextRenewal')} <Money value={preview.nextRenewalAmount} /></p>
                  <p className="text-sm">{t('changePlan.immediately')}</p>
                </div>
              )}
            </PreviewConfirm>
          )}
          {commit.error && !staleErr && <ProblemPanel error={commit.error} context="changePlan" />}
          {staleErr && (
            <div role="alert" className="alert alert-warning alert-soft">
              <span>{t('preview.stale')}</span>
              <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => { commit.clear(); if (target) void pick(target, true) }}>{t('preview.refresh')}</button>
            </div>
          )}
        </>
      )}
    </Dialog>
  )
}
