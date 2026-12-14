import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../../shared/lib/i18n'
import { Section } from '../../../shared/presentation/components/Section'
import { Money } from '../../../shared/presentation/components/Money'
import { fromWire as mMoney } from '../../../shared/domain/money'
import { canReverse } from '../../domain/rules'
import { ActionButton } from '../components/ActionButton'
import { asEnum } from '../components/ActionDialog'
import { failureOf, useOps, useOpsQuery, useRefresh, useTenant } from '../features/queries'

type Rec = Record<string, unknown>
const rec = (v: unknown): Rec | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : undefined)
const str = (v: unknown) => (typeof v === 'string' ? v : undefined)

export function SubscriptionPage() {
  const t = useMsg()
  const { locale } = useLocale()
  const ops = useOps()
  const { tenantId } = useTenant()
  const refresh = useRefresh('subscription', tenantId)
  const q = useOpsQuery(['subscription', tenantId], () => ops.billing.getSubscription(tenantId))
  const none = q.isError && failureOf(q.error)?.code === 'SUBSCRIPTION_NOT_FOUND'
  const d = (iso?: string) => (iso ? new Date(iso).toLocaleString(locale) : '—')
  const stub = (
    <ActionButton label={t('op.sub.stub')} variant="primary" action="conversion.stub" title={t('op.sub.stub')}
      fields={[{ name: 'plan', label: t('upgrade.plan'), type: 'select', required: true, options: ['starter', 'pro', 'enterprise'].map((p) => ({ value: p, label: p })) }, { name: 'interval', label: t('upgrade.interval'), type: 'select', required: true, options: [{ value: 'month', label: t('interval.month') }, { value: 'year', label: t('interval.year') }] }, { name: 'seats', label: t('upgrade.seats'), type: 'number', required: true }]}
      validate={(v) => (Number(v.seats) >= 1 && Number.isInteger(Number(v.seats)) ? undefined : 'op.err.seats')}
      confirmLabel={(v) => t('op.sub.stubConfirm', { plan: v.plan ?? '', seats: v.seats ?? '' })}
      run={(v, reason, key) => ops.billing.conversionStub(tenantId, { plan: asEnum(v.plan), interval: asEnum(v.interval), licensed_seats: Number(v.seats), reason }, key)} onDone={() => void refresh()} />
  )
  return (
    <div className="space-y-4">
      {none ? (
        <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2"><p role="status">{t('op.sub.noAccount')}</p>{stub}</section>
      ) : (
        <Section q={q}>
          {(s) => {
            const saga = rec(s.saga)
            const sagaId = str(saga?.saga_id)
            const sagaState = str(saga?.state)
            const confirmedAt = str(saga?.confirmed_at)
            return (
              <>
                <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="o6-sum">
                  <h2 id="o6-sum" className="text-base font-semibold text-aura-text">{t('plan.subscription')}</h2>
                  <dl className="grid grid-cols-2 gap-1">
                    <dt>{t('plan.plan')}</dt><dd>{s.plan ?? '—'} · {s.status ?? '—'}</dd>
                    <dt>{t('op.sub.origin')}</dt><dd>{s.origin ?? '—'}</dd>
                    <dt>{t('op.sub.provider')}</dt><dd>{s.provider ?? '—'}</dd>
                    <dt>{t('plan.seats')}</dt><dd>{s.licensed_seats ?? '—'}</dd>
                    <dt>{t('plan.unitPrice')}</dt><dd><Money value={mMoney(s.unit_price)} /></dd>
                    <dt>{t('plan.nextRenewal')}</dt><dd>{d(s.current_period_end)}</dd>
                    <dt>{t('op.sub.collection')}</dt><dd>{s.collection_paused ? t('op.sub.paused') : t('op.sub.running')}</dd>
                  </dl>
                  <div className="flex flex-wrap gap-2">
                    {/* No plan, seat, cancel or add-on purchase control anywhere (D-H1): operators never act for a tenant. */}
                    <ActionButton label={s.collection_paused ? t('op.sub.continue') : t('op.sub.pause')} action="collection.pause" title={t('op.sub.collection')}
                      summary={<p>{t('op.sub.pauseNote')}</p>} fields={[]} confirmLabel={() => (s.collection_paused ? t('op.sub.continue') : t('op.sub.pause'))}
                      run={(_v, reason, key) => ops.billing.collectionPause(tenantId, { paused: !s.collection_paused, reason }, key)} onDone={() => void refresh()} />
                    {canReverse({ ...(sagaState ? { state: sagaState } : {}), ...(confirmedAt ? { confirmedAt } : {}) }) && (
                      <ActionButton label={t('op.sub.reverse')} variant="error" action="conversion.reverse" title={t('op.sub.reverse')}
                        summary={<p>{t('op.sub.reverseWindow')}</p>} fields={[{ name: 'refund', label: t('op.sub.refundToo'), type: 'checkbox' }]} confirmLabel={() => t('op.sub.reverse')}
                        run={(v, reason, key) => ops.billing.reverseConversion(tenantId, { refund: v.refund === 'true', reason }, key)} onDone={() => void refresh()} />
                    )}
                    {sagaId && sagaState !== 'confirmed' && (
                      <ActionButton label={t('op.sub.sagaAction')} action="saga.retry" title={t('op.sub.sagaAction')}
                        fields={[{ name: 'action', label: t('op.sub.action'), type: 'select', required: true, options: ['retry', 'refund', 'resolved_manually'].map((a) => ({ value: a, label: a })) }]} confirmLabel={(v) => t('op.sub.sagaConfirm', { action: v.action ?? '' })}
                        run={(v, reason, key) => ops.billing.sagaAction(tenantId, sagaId, { action: asEnum(v.action), reason }, key)} onDone={() => void refresh()} />
                    )}
                    {s.provider && s.provider !== 'manual' && <a className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" href="https://dashboard.stripe.com" target="_blank" rel="noopener noreferrer">{t('op.sub.openStripe')}</a>}
                  </div>
                </section>
                {saga && <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5"><h2 className="text-base font-semibold text-aura-text">{t('op.sub.saga')}</h2><p>{sagaState ?? '—'} · {t('op.sub.nextAttempt')}: {d(str(saga.next_attempt_at))}</p></section>}
                <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="o6-led">
                  <h2 id="o6-led" className="text-base font-semibold text-aura-text">{t('op.sub.ledger')}</h2>
                  {(s.ledger ?? []).length === 0 ? <p>{t('common.none')}</p> : (
                    <div className="overflow-x-auto"><table className="data-table"><caption className="sr-only">{t('op.sub.ledger')}</caption>
                      <thead><tr><th>{t('op.sub.event')}</th><th>{t('common.status')}</th><th>{t('op.sub.outcome')}</th><th>{t('common.date')}</th><th /></tr></thead>
                      <tbody>{(s.ledger ?? []).map((r) => (
                        <tr key={r.provider_event_id}><td>{r.event_type}</td><td>{r.status}</td><td>{r.outcome}</td><td>{d(r.received_at)}</td>
                          <td>{['failed', 'received', 'processing'].includes(r.status ?? '') && s.provider && r.provider_event_id && (
                            <ActionButton label={t('op.sub.replay')} action="ledger.replay" title={t('op.sub.replay')} fields={[]} confirmLabel={() => t('op.sub.replay')} run={(_v, reason, key) => ops.billing.replay(s.provider ?? '', r.provider_event_id ?? '', reason, key)} onDone={() => void refresh()} />)}</td></tr>
                      ))}</tbody></table></div>
                  )}
                </section>
                <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5"><h2 className="text-base font-semibold text-aura-text">{t('op.sub.purchases')}</h2>
                  <ul>{[...(s.seat_purchases ?? []), ...(s.quota_addon_purchases ?? [])].map((p) => <li key={p.purchase_id}>{p.kind} · {p.status} · <Money value={mMoney(p.amount)} /></li>)}</ul>
                </section>
              </>
            )
          }}
        </Section>
      )}
    </div>
  )
}
