import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../../shared/lib/i18n'
import { LimitMeter } from '../../../shared/presentation/components/LimitMeter'
import { Money } from '../../../shared/presentation/components/Money'
import { ProblemPanel } from '../../../shared/presentation/components/ProblemPanel'
import { intentKeys } from '../../../shared/domain/idempotency'
import { trialLayout, clampBuySeats } from '../../domain/rules'
import { ActionGate } from '../components/ActionGate'
import { Section } from '../../../shared/presentation/components/Section'
import { BuySeatsDialog } from '../dialogs/BuySeatsDialog'
import { ScheduleReductionDialog } from '../dialogs/ScheduleReductionDialog'
import { useServices } from '../features/services'
import { invalidateBilling, useQueryClient, useReadOnly, useSeatPurchases, useSeatUsage, useSubscription, useTenantId } from '../features/queries'
import { useCommand } from '../features/useCommand'

export function SeatsPage() {
  const t = useMsg()
  const { locale } = useLocale()
  const { billing } = useServices()
  const qc = useQueryClient()
  const tid = useTenantId()
  const sub = useSubscription()
  const seats = useSeatUsage()
  const history = useSeatPurchases()
  const [params, setParams] = useSearchParams()
  const buyParam = params.get('buy')
  const [buyOpen, setBuyOpen] = useState(buyParam !== null)
  const [redOpen, setRedOpen] = useState(false)
  const cancel = useCommand()
  const readOnly = useReadOnly()
  const reductionKeys = useRef(intentKeys())
  const s = sub.data
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold text-aura-text">{t('seats.title')}</h1>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-3" aria-labelledby="seats-h">
          <h2 id="seats-h" className="text-base font-semibold text-aura-text">{t('seats.licensed')}</h2>
          <Section q={sub}>
            {(x) =>
              trialLayout(x) ? (
                <div className="space-y-2"><p>{t('seats.trial')}</p>{x.actions.has('start_subscription') && <Link className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" to="/billing/upgrade">{t('plan.upgrade')}</Link>}</div>
              ) : (
                <>
                  <Section q={seats}>{(u) => <LimitMeter label={t('seats.usedSeats')} used={u.activeUsers + u.pendingInvitations} limit={x.licensedSeats ?? u.licensedSeats} />}</Section>
                  {seats.data && <p className="text-sm">{t('seats.breakdown', { active: seats.data.activeUsers, pending: seats.data.pendingInvitations })}</p>}
                  <p className="text-sm text-aura-muted">{t('seats.hardCap')}</p>
                  {x.scheduledReduction && (
                    <div className="alert alert-info alert-soft" role="status">
                      <span>{t('plan.reducingTo', { seats: x.scheduledReduction.targetSeats ?? 0, date: x.scheduledReduction.effectiveAt ? new Date(x.scheduledReduction.effectiveAt).toLocaleDateString(locale) : '' })}</span>
                      <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" disabled={cancel.busy || readOnly} {...(readOnly ? { title: t('common.readOnlyTooltip') } : {})} onClick={() => void cancel.run(async () => { await billing.cancelReduction(reductionKeys.current.for(`${x.recordVersion ?? 0}:${x.scheduledReduction?.targetSeats ?? 0}`)); reductionKeys.current.reset(); invalidateBilling(qc, tid) })}>{t('seats.cancelReduction')}</button>
                    </div>
                  )}
                  {cancel.error && <ProblemPanel error={cancel.error} context="seats" />}
                </>
              )
            }
          </Section>
          {s && (
            <div className="flex gap-2">
              <ActionGate sub={s} action="buy_seats">{(p) => <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" {...p} onClick={() => setBuyOpen(true)}>{t('seats.buy')}</button>}</ActionGate>
              <ActionGate sub={s} action="schedule_reduction">{(p) => <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--shell-danger-bg,#c71d58)] bg-[var(--shell-danger-bg,#c71d58)] px-3 py-1.5 text-sm font-medium text-white transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50" {...p} onClick={() => setRedOpen(true)}>{t('seats.reduce')}</button>}</ActionGate>
            </div>
          )}
          {sub.isError && null}
        </section>
        <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="sp-h">
          <h2 id="sp-h" className="text-base font-semibold text-aura-text">{t('seats.history')}</h2>
          <Section q={history}>
            {(d) => {
              const rows = d.pages.flatMap((p) => p.items)
              return rows.length === 0 ? <p>{t('common.none')}</p> : (
                <div className="overflow-x-auto"><table className="data-table">
                  <caption className="sr-only">{t('seats.history')}</caption>
                  <thead><tr><th>{t('common.date')}</th><th>{t('seats.colSeats')}</th><th>{t('common.amount')}</th><th>{t('common.status')}</th></tr></thead>
                  <tbody>{rows.map((r) => <tr key={r.id}><td>{r.createdAt ? new Date(r.createdAt).toLocaleDateString(locale) : '—'}</td><td>{r.seatsAfter ?? '—'}</td><td><Money value={r.amount} /></td><td>{t(`purchaseStatus.${r.status}`)}</td></tr>)}</tbody>
                </table></div>
              )
            }}
          </Section>
          {history.hasNextPage && <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => void history.fetchNextPage()}>{t('common.loadMore')}</button>}
        </section>
      </div>
      {s && <BuySeatsDialog open={buyOpen} onClose={() => { setBuyOpen(false); if (buyParam !== null) setParams({}, { replace: true }) }} licensed={s.licensedSeats ?? 0} initial={clampBuySeats(Number(buyParam ?? 1), s.licensedSeats ?? 0)} />}
      {s && <ScheduleReductionDialog open={redOpen} onClose={() => setRedOpen(false)} sub={s} />}
    </div>
  )
}
