import { useState } from 'react'
import { useMsg } from '../../../shared/lib/i18n'
import { ProblemPanel } from '../../../shared/presentation/components/ProblemPanel'
import { Section } from '../../../shared/presentation/components/Section'
import { isApiFailure, type AppError } from '../../../shared/domain/errors'
import { monthValid, safeFilename } from '../../domain/rules'
import { ActionButton } from '../components/ActionButton'
import { useOps, useOpsQuery, useRefresh } from '../features/queries'

/** Saves text the server sent, under a sanitised file name; the object URL is revoked right after the click. */
export function saveText(text: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function ReportsPage() {
  const t = useMsg()
  const ops = useOps()
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [err, setErr] = useState<AppError | undefined>()
  const refresh = useRefresh('plans')
  const drift = useOpsQuery(['drift'], () => ops.usage.drift())
  const plans = useOpsQuery(['plans'], () => ops.entitlements.listPlans())
  const trial = useOpsQuery(['trial-report', month], () => ops.usage.trialReport(monthValid(month) ? month : undefined), { enabled: monthValid(month) })

  async function download(template: '/v1/operator/billing/reports/trial-addons' | '/v1/operator/usage/reports/trial-usage', fallback: string) {
    setErr(undefined)
    try {
      const r = await ops.csv(template, { month })
      saveText(r.text, safeFilename(r.filename, fallback))
    } catch (e) {
      setErr(isApiFailure(e) ? e.app : { code: 'UNKNOWN', status: 0, fields: [], ext: {}, source: 'unknown' })
    }
  }
  const planList = Array.isArray(plans.data) ? (plans.data as unknown[]).map((p) => (typeof p === 'string' ? p : String((p as { code?: string }).code ?? ''))) : []
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-aura-text">{t('op.reports.title')}</h1>
      <label>{t('op.usage.month')} <input type="month" className="w-auto rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
      {err && <ProblemPanel error={err} context="reports" />}
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="rp-h">
        <h2 id="rp-h" className="text-base font-semibold text-aura-text">{t('op.reports.csv')}</h2>
        <div className="flex gap-2">
          <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" disabled={!monthValid(month)} onClick={() => void download('/v1/operator/billing/reports/trial-addons', 'trial-addons.csv')}>{t('op.reports.trialAddons')}</button>
          <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" disabled={!monthValid(month)} onClick={() => void download('/v1/operator/usage/reports/trial-usage', 'trial-usage.csv')}>{t('op.reports.trialUsage')}</button>
        </div>
        <Section q={trial}>{(r) => <div className="overflow-x-auto"><table className="data-table"><caption className="sr-only">{t('op.reports.trialUsage')}</caption><thead><tr><th>{t('op.tenant')}</th><th>{t('plan.plan')}</th><th>{t('addons.tokens')}</th></tr></thead><tbody>{(r.rows ?? []).map((x) => <tr key={x.tenant_id}><td><code>{x.tenant_id?.slice(0, 8)}</code></td><td>{x.plan_code}</td><td>{x.trial_profile_tokens_used}</td></tr>)}</tbody></table></div>}</Section>
      </section>
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5" aria-labelledby="dr2-h">
        <h2 id="dr2-h" className="text-base font-semibold text-aura-text">{t('op.reports.drift')}</h2>
        <Section q={drift}>{(d) => ((d.items ?? []).length === 0 ? <p>{t('common.none')}</p> : <ul>{(d.items ?? []).map((x, i) => <li key={i}>{x.tenant_id?.slice(0, 8)} · {x.target} · {x.acked_version}/{x.desired_version} · {x.attempts}{x.frozen ? ' · frozen' : ''}</li>)}</ul>)}</Section>
      </section>
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="pc-h">
        <h2 id="pc-h" className="text-base font-semibold text-aura-text">{t('op.reports.planCache')}</h2>
        <Section q={plans}>{() => <ul>{planList.map((code) => <li key={code} className="flex items-center gap-2">{code}
          <ActionButton platform label={t('op.reports.refresh')} action="plans.refresh" title={`${t('op.reports.refresh')} ${code}`} fields={[]} confirmLabel={() => t('op.reports.refresh')} run={(_v, _reason, key) => ops.entitlements.refreshPlan(code, key)} onDone={() => void refresh()} /></li>)}</ul>}</Section>
      </section>
    </div>
  )
}
