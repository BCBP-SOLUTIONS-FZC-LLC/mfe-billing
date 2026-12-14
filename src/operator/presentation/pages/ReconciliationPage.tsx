import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useMsg } from '../../../shared/lib/i18n'
import { Section } from '../../../shared/presentation/components/Section'
import { ActionButton } from '../components/ActionButton'
import { asEnum } from '../components/ActionDialog'
import { monthValid } from '../../domain/rules'
import { useOps } from '../features/queries'
import { useStoredIds } from '../features/storedIds'

/** The run ids and the selected run belong to the page (one instance of the stored ids), so a run that was just started shows up and opens. */
function useRuns(name: string) {
  const store = useStoredIds(name)
  const [sel, setSel] = useState<string | undefined>(store.ids[0])
  return { ...store, sel, setSel, started: (id: string) => { if (store.add(id)) setSel(id) } }
}
type Runs = ReturnType<typeof useRuns>

function RunPicker({ name, runs, load, render }: { name: string; runs: Runs; load: (id: string) => Promise<unknown>; render: (run: never) => React.ReactNode }) {
  const t = useMsg()
  const { ids, add, sel, setSel } = runs
  const [paste, setPaste] = useState('')
  const q = useQuery({ queryKey: ['op', name, sel], queryFn: () => load(sel as string), enabled: !!sel, staleTime: 0, retry: false })
  return (
    <div className="space-y-2">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (add(paste.trim())) { setSel(paste.trim()); setPaste('') } }}>
        <input className="flex-1 rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" placeholder={t('op.recon.paste')} aria-label={t('op.recon.paste')} value={paste} onChange={(e) => setPaste(e.target.value)} />
        <button type="submit" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50">{t('op.recon.open')}</button>
      </form>
      {ids.length > 0 && <ul className="flex flex-wrap gap-1">{ids.map((i) => <li key={i}><button type="button" className={`btn btn-xs ${i === sel ? 'btn-primary' : ''}`} onClick={() => setSel(i)}>{i.slice(0, 8)}</button></li>)}</ul>}
      {sel && <Section q={q}>{(r) => render(r as never)}</Section>}
    </div>
  )
}
export const useRunIds = useStoredIds

export function ReconciliationPage() {
  const t = useMsg()
  const ops = useOps()
  const billingRuns = useRuns('recon-billing')
  const usageRuns = useRuns('recon-usage')
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold text-aura-text">{t('op.recon.title')}</h1>
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-3" aria-labelledby="rb-h">
        <h2 id="rb-h" className="text-base font-semibold text-aura-text">{t('op.recon.billing')}</h2>
        <ActionButton platform label={t('op.recon.start')} variant="primary" action="recon.billing" title={t('op.recon.billing')}
          fields={[{ name: 'provider', label: t('op.sub.provider'), type: 'select', required: true, initial: 'stripe', options: [{ value: 'stripe', label: 'stripe' }, { value: 'manual', label: 'manual' }] }, { name: 'start', label: t('op.recon.from'), type: 'datetime-local', required: true }, { name: 'end', label: t('op.recon.to'), type: 'datetime-local', required: true }, { name: 'repair', label: t('op.recon.autoRepair'), type: 'checkbox' }]}
          validate={(v) => { const a = new Date(v.start ?? '').getTime(); const b = new Date(v.end ?? '').getTime(); return !(b > a) ? 'op.err.window' : b - a > 35 * 86_400_000 ? 'op.err.window35' : undefined }}
          confirmLabel={() => t('op.recon.start')}
          run={(v, reason, key) => ops.billing.startReconciliation({ provider: asEnum(v.provider), window_start: new Date(v.start ?? '').toISOString(), window_end: new Date(v.end ?? '').toISOString(), auto_repair: v.repair === 'true', reason }, key)}
          onDone={(r) => { if (r.run_id) billingRuns.started(r.run_id) }} />
        <RunPicker name="recon-billing" runs={billingRuns} load={(id) => ops.billing.getReconciliation(id)} render={(r: { run_id?: string; status?: string; counts?: Record<string, number>; findings?: { kind?: string; tenant_id?: string; auto_repaired?: boolean }[] }) => (
          <div><p>{r.status} · {JSON.stringify(r.counts ?? {})}</p><ul>{(r.findings ?? []).map((f, i) => <li key={i}>{f.kind} · {f.tenant_id}{f.auto_repaired ? ' · repaired' : ''}</li>)}</ul></div>
        )} />
      </section>
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-3" aria-labelledby="ru-h">
        <h2 id="ru-h" className="text-base font-semibold text-aura-text">{t('op.recon.usage')}</h2>
        <ActionButton platform label={t('op.recon.start')} variant="primary" action="recon.usage" title={t('op.recon.usage')}
          fields={[{ name: 'month', label: t('op.usage.month'), required: true, hint: 'YYYY-MM' }, { name: 'provider', label: t('op.sub.provider'), required: true }, { name: 'kind', label: t('op.recon.source'), type: 'select', required: true, options: [{ value: 'cur', label: 'cur' }, { value: 'manual', label: 'manual' }] }, { name: 'ref', label: t('op.recon.sourceRef'), required: true }]}
          validate={(v) => (monthValid(v.month ?? '') ? undefined : 'op.err.month')}
          confirmLabel={() => t('op.recon.start')}
          run={(v, reason, key) => ops.usage.startRecon({ month: v.month ?? '', provider: v.provider ?? '', source_kind: asEnum(v.kind), source_ref: v.ref ?? '', reason }, key)}
          onDone={(r) => { if (r.run_id) usageRuns.started(r.run_id) }} />
        <RunPicker name="recon-usage" runs={usageRuns} load={(id) => ops.usage.getRecon(id)} render={(r: { status?: string; totals?: { delta_tokens?: number; delta_pct?: number }; findings?: { key?: string; delta_tokens?: number; over_threshold?: boolean }[] }) => (
          <div><p>{t('op.recon.deltaLine', { status: r.status ?? '', tokens: String(r.totals?.delta_tokens ?? ''), pct: String(r.totals?.delta_pct ?? '') })}</p><ul>{(r.findings ?? []).map((f, i) => <li key={i}>{f.key} · {f.delta_tokens}{f.over_threshold ? ` · ${t('op.recon.overThreshold')}` : ''}</li>)}</ul></div>
        )} />
      </section>
    </div>
  )
}
