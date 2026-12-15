import { useMsg } from '../../../shared/lib/i18n'
import { Section } from '../../../shared/presentation/components/Section'
import { POLL_PLANS } from '../../../shared/domain/pollPlans'
import { startPolling } from '../../../shared/lib/polling'
import { limitOverrideValid } from '../../domain/rules'
import { ActionButton } from '../components/ActionButton'
import { useOps, useOpsQuery, useRefresh, useTenant } from '../features/queries'

const KEYS = ['llm_token_quota_monthly', 'api_request_budget_monthly', 'api_rate_limit_rps', 'workflow_template_limit', 'tender_limit']
const PROFILES = ['trial_specific', 'reduced_plan', 'full_plan', 'custom']

export function EntitlementsPage() {
  const t = useMsg()
  const ops = useOps()
  const { tenantId } = useTenant()
  const refresh = useRefresh('ent', tenantId)
  const eff = useOpsQuery(['ent', tenantId, 'effective'], () => ops.entitlements.get(tenantId, true))
  const ov = useOpsQuery(['ent', tenantId, 'overrides'], () => ops.entitlements.listOverrides(tenantId))
  const trial = useOpsQuery(['ent', tenantId, 'trial'], () => ops.entitlements.getTrialProfile(tenantId))
  const trialOv = useOpsQuery(['ent', tenantId, 'trialOv'], () => ops.entitlements.listTrialOverrides(tenantId))
  /** After any write, read the effective set until its version rises (≤ 10 s). */
  const afterWrite = () => {
    const v0 = eff.data?.version ?? 0
    startPolling(POLL_PLANS.operatorWriteReflected, async () => {
      const e = await ops.entitlements.get(tenantId, true)
      void refresh()
      return (e.version ?? 0) > v0
    })
  }
  const valueField = { name: 'value', label: t('op.ent.value'), hint: t('op.ent.valueHint') }
  const parse = (s: string | undefined): number | null | undefined => (s === undefined || s.trim() === '' ? null : Number.isFinite(Number(s)) ? Number(s) : undefined)
  return (
    <div className="space-y-4">
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="eff-h">
        <h2 id="eff-h" className="text-base font-semibold text-aura-text">{t('op.ent.effective')}</h2>
        <Section q={eff}>
          {(e) => (
            <dl className="grid grid-cols-2 gap-1">
              <dt>{t('plan.plan')}</dt><dd>{e.plan_code}</dd>
              <dt>{t('op.ent.state')}</dt><dd>{e.state}</dd>
              <dt>{t('op.ent.version')}</dt><dd>{e.version}</dd>
              <dt>{t('limit.modelTier')}</dt><dd>{e.model_tier}</dd>
              {KEYS.map((k) => <><dt key={`${k}-l`}>{k}</dt><dd key={`${k}-v`}>{e.limits?.[k]?.value ?? t('meter.unlimited')}{e.limits?.[k]?.addon_balance ? ` (+${e.limits[k]?.addon_balance})` : ''}</dd></>)}
              <dt>{t('op.ent.flags')}</dt><dd>{(e.feature_flags ?? []).join(', ') || '—'}</dd>
            </dl>
          )}
        </Section>
        <p className="text-sm">{t('op.ent.flagsNote')}</p>
      </section>
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="ov-h">
        <h2 id="ov-h" className="text-base font-semibold text-aura-text">{t('op.ent.overrides')}</h2>
        <Section q={ov}>
          {(list) => (
            <div className="overflow-x-auto"><table className="data-table"><caption className="sr-only">{t('op.ent.overrides')}</caption>
              <thead><tr><th>{t('op.ent.limit')}</th><th>{t('op.ent.value')}</th><th /></tr></thead>
              <tbody>{KEYS.map((k) => {
                const cur = (list ?? []).find((o) => o.limit_key === k)
                return (
                  <tr key={k}><td>{k}</td><td>{cur ? (cur.value ?? t('meter.unlimited')) : '—'}</td>
                    <td className="space-x-1">
                      <ActionButton label={t('op.ent.set')} action="ent.override.set" title={`${t('op.ent.set')} ${k}`} fields={[valueField, { name: 'expires', label: t('op.ent.expires'), type: 'datetime-local' }]}
                        validate={(v) => { const n = parse(v.value); return n === undefined || !limitOverrideValid(k, n) ? 'op.err.limit' : undefined }}
                        confirmLabel={() => t('op.ent.set')}
                        run={(v, reason, key) => ops.entitlements.setOverride(tenantId, k, { value: parse(v.value) as number, reason, ...(v.expires ? { expires_at: new Date(v.expires).toISOString() } : {}) }, key)} onDone={afterWrite} />
                      {cur && <ActionButton label={t('op.ent.remove')} variant="error" action="ent.override.remove" title={`${t('op.ent.remove')} ${k}`} fields={[]} confirmLabel={() => t('op.ent.remove')} run={(_v, reason, key) => ops.entitlements.removeOverride(tenantId, k, reason, key)} onDone={afterWrite} />}
                    </td></tr>
                )
              })}</tbody></table></div>
          )}
        </Section>
      </section>
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="tr-h">
        <h2 id="tr-h" className="text-base font-semibold text-aura-text">{t('op.ent.trial')}</h2>
        <Section q={trial}>{(a) => <p>{a.profile ?? '—'} · {a.starts_at ?? ''} → {a.ends_at ?? ''}</p>}</Section>
        <div className="flex gap-2">
          <ActionButton label={t('op.ent.assign')} action="ent.trial.assign" title={t('op.ent.assign')}
            fields={[{ name: 'plan', label: t('upgrade.plan'), required: true }, { name: 'profile', label: t('op.ent.profile'), type: 'select', required: true, options: PROFILES.map((p) => ({ value: p, label: p })) }, { name: 'starts', label: t('op.ent.starts'), type: 'datetime-local', required: true }, { name: 'ends', label: t('op.ent.ends'), type: 'datetime-local', required: true }]}
            validate={(v) => (v.ends && new Date(v.ends).getTime() > Date.now() ? undefined : 'op.err.endsInPast')}
            confirmLabel={() => t('op.ent.assign')}
            run={(v, reason, key) => ops.entitlements.assignTrialProfile(tenantId, { plan_code: v.plan, profile: v.profile, starts_at: new Date(v.starts ?? '').toISOString(), ends_at: new Date(v.ends ?? '').toISOString(), reason }, key)} onDone={afterWrite} />
          <PurgeTrial afterWrite={afterWrite} />
        </div>
        <h3 className="font-medium">{t('op.ent.trialOverrides')}</h3>
        <Section q={trialOv}>{(l) => ((l ?? []).length === 0 ? <p>{t('common.none')}</p> : <ul>{(l ?? []).map((o) => <li key={o.limit_key}>{o.limit_key}: {o.value}</li>)}</ul>)}</Section>
      </section>
    </div>
  )
}

/**
 * Declared at module level on purpose: inside the page it would be a new component type on every render, so a
 * query refresh would remount it and close the dialog with the operator's typing in it.
 * Destructive, so it needs a typed confirmation: the tenant slug, or the tenant id when the slug is unknown.
 */
function PurgeTrial({ afterWrite }: { afterWrite: () => void }) {
  const t = useMsg()
  const ops = useOps()
  const { tenantId, tenant } = useTenant()
  return <ActionButton label={t('op.ent.purge')} variant="error" action="ent.trial.purge" title={t('op.ent.purge')} summary={<p>{t('op.ent.purgeNote')}</p>} fields={[]} typedConfirm={tenant?.slug ?? tenantId} confirmLabel={() => t('op.ent.purge')} run={(_v, _reason, key) => ops.entitlements.purgeTrial(tenantId, key)} onDone={afterWrite} />
}
