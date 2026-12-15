import { useSearchParams } from 'react-router-dom'
import { useMsg } from '../../../shared/lib/i18n'
import { Section } from '../../../shared/presentation/components/Section'
import { monthValid } from '../../domain/rules'
import { ActionButton } from '../components/ActionButton'
import { useOps, useOpsQuery, useRefresh, useTenant } from '../features/queries'

const thisMonth = () => new Date().toISOString().slice(0, 7)

export function UsagePage() {
  const t = useMsg()
  const ops = useOps()
  const { tenantId } = useTenant()
  const [sp, setSp] = useSearchParams()
  const raw = sp.get('month') ?? thisMonth()
  const month = monthValid(raw) ? raw : thisMonth()
  const refresh = useRefresh('usage', tenantId)
  const q = useOpsQuery(['usage', tenantId, month], () => ops.usage.month(tenantId, month))
  const setMonth = (m: string) => { const n = new URLSearchParams(sp); n.set('month', m); setSp(n, { replace: true }) }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label>{t('op.usage.month')} <input type="month" className="w-auto rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" value={month} onChange={(e) => monthValid(e.target.value) && setMonth(e.target.value)} /></label>
        <ActionButton label={t('op.usage.correct')} action="usage.correction" title={t('op.usage.correct')}
          fields={[{ name: 'resource', label: t('op.usage.resource'), type: 'select', required: true, options: [{ value: 'llm_tokens', label: 'llm_tokens' }, { value: 'api_requests', label: 'api_requests' }] }, { name: 'delta', label: t('op.usage.delta'), type: 'number', required: true }, { name: 'shortfall', label: t('op.usage.shortfallRef') }]}
          validate={(v) => (Number.isInteger(Number(v.delta)) && Number(v.delta) !== 0 ? undefined : 'op.err.delta')}
          confirmLabel={(v) => t('op.usage.correctConfirm', { delta: v.delta ?? '' })}
          run={(v, reason, key) => ops.usage.correction(tenantId, { month, resource: v.resource ?? '', delta: Number(v.delta), reason, ...(v.shortfall ? { shortfall_ref: v.shortfall } : {}) }, key)}
          onDone={() => void refresh()} />
        <ActionButton label={t('op.usage.resync')} action="usage.limitsync" title={t('op.usage.resync')} summary={<p>{t('op.usage.resyncNote')}</p>} fields={[]} confirmLabel={() => t('op.usage.resync')} run={(_v, reason, key) => ops.usage.limitSync(tenantId, reason, key)} onDone={() => void refresh()} />
      </div>
      <Section q={q}>
        {(m) => (
          <>
            <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5"><h2 className="text-base font-semibold text-aura-text">{t('op.usage.periods')}</h2>
              <ul>{(m.periods ?? []).map((p, i) => <li key={`${p.start}-${i}`}>{p.start} → {p.end} · {p.kind} · {p.status}{(p.counters ?? []).map((c) => <span key={c.resource} className="ml-2">{c.resource}: {c.used}/{c.evaluated_limit ?? '∞'}</span>)}</li>)}</ul></section>
            <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5"><h2 className="text-base font-semibold text-aura-text">{t('op.usage.corrections')}</h2>
              {(m.corrections ?? []).length === 0 ? <p>{t('common.none')}</p> : <ul>{(m.corrections ?? []).map((c) => <li key={c.correction_id}><code>{c.correction_id}</code> <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => void navigator.clipboard?.writeText(c.correction_id ?? '')}>{t('op.copy')}</button> {c.resource} {c.delta}</li>)}</ul>}</section>
            <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5"><h2 className="text-base font-semibold text-aura-text">{t('op.usage.sync')}</h2>
              <ul>{(m.sync ?? []).map((s) => <li key={s.target}>{s.target}: {s.acked_version}/{s.desired_version}{s.frozen ? ' · frozen' : ''}{s.last_error ? ` · ${s.last_error}` : ''}</li>)}</ul></section>
          </>
        )}
      </Section>
    </div>
  )
}
