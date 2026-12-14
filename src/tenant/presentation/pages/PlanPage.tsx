import { Link } from 'react-router-dom'
import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../../shared/lib/i18n'
import { LimitMeter } from '../../../shared/presentation/components/LimitMeter'
import { Money } from '../../../shared/presentation/components/Money'
import { StatusChip } from '../../../shared/presentation/components/StatusChip'
import { buildLimitRows, trialLayout } from '../../domain/rules'
import type { Subscription } from '../../domain/types'
import { ActionGate } from '../components/ActionGate'
import { Section } from '../../../shared/presentation/components/Section'
import { useEntitlements, useSeatUsage, useSubscription, useTenantInfo, useUsage } from '../features/queries'
import { ChangePlanDialog } from '../dialogs/ChangePlanDialog'
import { CancelResumeDialogs } from '../dialogs/CancelResumeDialogs'
import { useState } from 'react'

export function PlanPage() {
  const t = useMsg()
  const sub = useSubscription()
  const ent = useEntitlements()
  const usage = useUsage()
  const seats = useSeatUsage()
  const info = useTenantInfo()
  const [changeOpen, setChangeOpen] = useState(() => new URLSearchParams(window.location.search).has('change'))
  const [cancelOpen, setCancelOpen] = useState<'cancel' | 'resume' | undefined>()
  const s = sub.data
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold text-aura-text">{t('plan.title')}</h1>
      <section aria-labelledby="sub-h" className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-3">
        <h2 id="sub-h" className="text-base font-semibold text-aura-text">{t('plan.subscription')}</h2>
        <Section q={sub}>{(x) => (trialLayout(x) ? <TrialCard sub={x} trialEnds={info.data?.trialEndsAt} /> : <SubscriptionCard sub={x} />)}</Section>
        {s && (
          <div className="flex flex-wrap gap-2">
            <ActionGate sub={s} action="change_plan">{(p) => <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" {...p} onClick={() => setChangeOpen(true)}>{t('plan.changePlan')}</button>}</ActionGate>
            <ActionGate sub={s} action="cancel">{(p) => <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" {...p} onClick={() => setCancelOpen('cancel')}>{t('plan.cancel')}</button>}</ActionGate>
            <ActionGate sub={s} action="resume">{(p) => <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" {...p} onClick={() => setCancelOpen('resume')}>{t('plan.resume')}</button>}</ActionGate>
            <ActionGate sub={s} action="reactivate">{(p) => <Link className={`btn btn-primary ${p.disabled ? 'btn-disabled' : ''}`} to="/billing/invoices#reactivate">{t('plan.reactivate')}</Link>}</ActionGate>
            <ActionGate sub={s} action="start_subscription">{() => <Link className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" to="/billing/upgrade">{t('plan.upgrade')}</Link>}</ActionGate>
          </div>
        )}
        {s && trialLayout(s) && !s.actions.has('start_subscription') && <p>{t('plan.askOwnerToUpgrade')}</p>}
        {s?.collectionPaused && <p role="status" className="alert alert-warning alert-soft">{t('plan.collectionPaused')}</p>}
        {s?.provider === 'manual' && <p role="status" className="alert alert-info alert-soft">{t('plan.managedByUs')}</p>}
      </section>

      <section aria-labelledby="lim-h" className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-4">
        <h2 id="lim-h" className="text-base font-semibold text-aura-text">{t('plan.limits')}</h2>
        <Section q={ent}>
          {(e) =>
            e === undefined ? (
              <p role="status">{t('plan.limitsSettingUp')}</p>
            ) : (
              <ul className="space-y-4">
                {buildLimitRows(e, usage.data, seats.data, s?.licensedSeats).map((r) => (
                  <li key={r.key}>{r.kind === 'text' ? <div className="flex justify-between"><span className="font-medium">{t(`limit.${r.key}`)}</span><span>{t(`limit.value.${r.text}`) === `limit.value.${r.text}` ? String(r.text) : t(`limit.value.${r.text}`)}</span></div> : r.kind === 'rate' ? <div className="flex justify-between"><span className="font-medium">{t(`limit.${r.key}`)}</span><span>{r.limit === null ? t('meter.unlimited') : t('limit.perSecond', { n: r.limit ?? 0 })}</span></div> : r.used !== undefined && r.limit !== undefined ? <LimitMeter label={t(`limit.${r.key}`)} used={r.used} limit={r.limit} /> : <div className="flex justify-between"><span className="font-medium">{t(`limit.${r.key}`)}</span><span>{r.limit === null ? t('meter.unlimited') : r.limit === undefined ? '—' : new Intl.NumberFormat().format(r.limit)}</span></div>}
                    {r.addon ? <p className="text-sm text-aura-muted">{t('limit.baseAndAddon', { base: r.base === null || r.base === undefined ? '∞' : new Intl.NumberFormat().format(r.base), addon: new Intl.NumberFormat().format(r.addon) })}</p> : null}
                  </li>
                ))}
              </ul>
            )
          }
        </Section>
        <nav className="flex flex-wrap gap-3" aria-label={t('plan.related')}>
          <Link className="link" to="/billing/usage">{t('nav.usage')}</Link>
          <Link className="link" to="/billing/seats">{t('nav.seats')}</Link>
          <Link className="link" to="/billing/add-ons">{t('nav.addOns')}</Link>
          <Link className="link" to="/billing/invoices">{t('nav.invoices')}</Link>
        </nav>
      </section>
      {s && <ChangePlanDialog open={changeOpen} onClose={() => setChangeOpen(false)} sub={s} />}
      {s && <CancelResumeDialogs mode={cancelOpen} onClose={() => setCancelOpen(undefined)} sub={s} />}
    </div>
  )
}

function SubscriptionCard({ sub }: { sub: Subscription }) {
  const t = useMsg()
  const { locale } = useLocale()
  const d = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(locale) : '—')
  return (
    <dl className="grid grid-cols-2 gap-2" data-testid="subscription-card">
      <dt>{t('plan.plan')}</dt><dd className="flex items-center gap-2"><span className="font-medium capitalize">{sub.plan ?? '—'}</span><StatusChip status={sub.status} autoRenew={sub.autoRenew} {...(sub.currentPeriodEnd ? { endsOn: sub.currentPeriodEnd } : {})} /></dd>
      <dt>{t('plan.interval')}</dt><dd>{sub.interval ? t(`interval.${sub.interval}`) : '—'}</dd>
      <dt>{t('plan.seats')}</dt><dd>{sub.licensedSeats ?? '—'}</dd>
      <dt>{t('plan.unitPrice')}</dt><dd><Money value={sub.unitPrice} />{sub.scheduledUnitPrice && <span className="block text-sm">{t('plan.fromDate', { date: d(sub.scheduledUnitPrice.effectiveAt) })} <Money value={sub.scheduledUnitPrice.amount} /></span>}</dd>
      <dt>{t('plan.nextRenewal')}</dt><dd>{d(sub.currentPeriodEnd)}{sub.renewalEstimate?.amount && <span className="block text-sm">{t('plan.estimate')} <Money value={sub.renewalEstimate.amount} /></span>}</dd>
      {sub.pendingPlanChange && <><dt>{t('plan.pendingChange')}</dt><dd>{t('plan.pendingChangeText', { plan: sub.pendingPlanChange.toPlan ?? '', date: d(sub.pendingPlanChange.effectiveAt) })}</dd></>}
      {sub.scheduledReduction && <><dt>{t('plan.scheduledReduction')}</dt><dd><Link className="link" to="/billing/seats">{t('plan.reducingTo', { seats: sub.scheduledReduction.targetSeats ?? 0, date: d(sub.scheduledReduction.effectiveAt) })}</Link></dd></>}
    </dl>
  )
}

function TrialCard({ sub, trialEnds }: { sub: Subscription; trialEnds: string | undefined }) {
  const t = useMsg()
  const [now] = useState(() => Date.now())
  const days = trialEnds ? Math.max(0, Math.ceil((new Date(trialEnds).getTime() - now) / 86_400_000)) : undefined
  return (
    <div data-testid="trial-card">
      <StatusChip status={sub.status} trial />
      <p className="mt-2">{days === undefined ? t('plan.trial') : t('plan.trialDays', { n: days })}</p>
    </div>
  )
}

