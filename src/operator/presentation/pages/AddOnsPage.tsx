import { useMsg } from '../../../shared/lib/i18n'
import { Section } from '../../../shared/presentation/components/Section'
import { ActionButton } from '../components/ActionButton'
import { failureOf, useOps, useOpsQuery, useRefresh, useTenant } from '../features/queries'

export function AddOnsPage() {
  const t = useMsg()
  const ops = useOps()
  const { tenantId } = useTenant()
  const refresh = useRefresh('addons', tenantId)
  const packs = useOpsQuery(['addons', tenantId, 'packs'], () => ops.entitlements.listAddons(tenantId))
  const draws = useOpsQuery(['addons', tenantId, 'draws'], () => ops.entitlements.drawdowns(tenantId))
  const shorts = useOpsQuery(['addons', tenantId, 'shorts'], () => ops.entitlements.tenantShortfalls(tenantId))
  const sub = useOpsQuery(['addons', tenantId, 'sub'], () => ops.billing.getSubscription(tenantId))
  const trial = sub.data?.trial === true || (sub.isError && failureOf(sub.error)?.code === 'SUBSCRIPTION_NOT_FOUND')
  return (
    <div className="space-y-4">
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="pk-h">
        <h2 id="pk-h" className="text-base font-semibold text-aura-text">{t('op.addons.packs')}</h2>
        <ActionButton label={t('op.addons.grant')} variant="primary" action="addon.grant" title={t('op.addons.grant')}
          fields={[{ name: 'tokens', label: t('addons.tokens'), type: 'number', required: true }, { name: 'expires', label: t('op.ent.expires'), type: 'datetime-local' }]}
          validate={(v) => (Number.isSafeInteger(Number(v.tokens)) && Number(v.tokens) > 0 ? undefined : 'op.err.tokens')}
          summary={<p className="text-sm">{t('op.addons.grantNote')}</p>} confirmLabel={(v) => t('op.addons.grantConfirm', { n: v.tokens ?? '' })}
          run={(v, reason, key) => ops.entitlements.grantAddon(tenantId, { limit_key: 'llm_token_quota_monthly', total_tokens: Number(v.tokens), reason, ...(v.expires ? { expires_at: new Date(v.expires).toISOString() } : {}) }, key)} onDone={() => void refresh()} />
        <Section q={packs}>
          {(l) => (l ?? []).length === 0 ? <p>{t('common.none')}</p> : (
            <div className="overflow-x-auto"><table className="data-table"><caption className="sr-only">{t('op.addons.packs')}</caption>
              <thead><tr><th>{t('addons.tokens')}</th><th>{t('op.addons.remaining')}</th><th>{t('common.status')}</th><th>{t('op.ent.expires')}</th><th /></tr></thead>
              <tbody>{(l ?? []).map((a) => (
                <tr key={a.id}><td>{a.total_tokens}</td><td>{a.remaining_tokens}</td><td>{a.status}</td><td>{a.expires_at ?? '—'}</td>
                  <td>{a.removable && <ActionButton label={t('op.addons.remove')} variant="error" action="addon.remove" title={t('op.addons.remove')} fields={[]} confirmLabel={() => t('op.addons.remove')} run={(_v, reason, key) => ops.entitlements.removeAddon(tenantId, a.id ?? '', reason, key)} onDone={() => void refresh()} />}</td></tr>
              ))}</tbody></table></div>
          )}
        </Section>
      </section>
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5" aria-labelledby="dr-h">
        <h2 id="dr-h" className="text-base font-semibold text-aura-text">{t('op.addons.drawdowns')}</h2>
        <Section q={draws}>{(l) => ((l ?? []).length === 0 ? <p>{t('common.none')}</p> : <ul>{(l ?? []).map((d) => <li key={d.id}>{d.period_start} · {d.tokens_consumed}</li>)}</ul>)}</Section>
      </section>
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5" aria-labelledby="sh-h">
        <h2 id="sh-h" className="text-base font-semibold text-aura-text">{t('op.addons.shortfalls')}</h2>
        <Section q={shorts}>{(l) => ((l.items ?? []).length === 0 ? <p>{t('common.none')}</p> : <ul>{(l.items ?? []).map((s) => <li key={s.id}>{s.id} · {s.status ?? ''} · {s.requested} / {s.available}</li>)}</ul>)}</Section>
      </section>
      {trial && (
        <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="cap-h">
          <h2 id="cap-h" className="text-base font-semibold text-aura-text">{t('op.addons.trialCap')}</h2>
          <p className="text-sm">{t('op.addons.trialCapNote')}</p>
          <ActionButton label={t('op.addons.changeCap')} action="addon.trialcap" title={t('op.addons.changeCap')}
            fields={[{ name: 'packs', label: t('op.addons.maxPacks'), type: 'number', required: true, initial: '1' }, { name: 'amount', label: t('op.addons.maxAmount'), type: 'number', required: true, initial: '5000' }]}
            validate={(v) => (Number(v.packs) >= 1 && Number(v.packs) <= 10 && Number(v.amount) >= 1 && Number(v.amount) <= 200000 ? undefined : 'op.err.cap')}
            confirmLabel={() => t('op.addons.changeCap')}
            run={(v, reason, key) => ops.billing.trialAddonCap(tenantId, { max_packs: Number(v.packs), max_amount_minor: Number(v.amount), reason }, key)} />
        </section>
      )}
    </div>
  )
}
