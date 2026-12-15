import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useMsg } from '../../../shared/lib/i18n'
import { Section } from '../../../shared/presentation/components/Section'
import { ActionButton } from '../components/ActionButton'
import { asEnum } from '../components/ActionDialog'
import { useOps, useRefresh } from '../features/queries'

const RES = ['accepted_loss', 'entitlement_correction', 'metering_correction', 'billing_escalation']

export function ShortfallsPage() {
  const t = useMsg()
  const ops = useOps()
  const [status, setStatus] = useState('open')
  const refresh = useRefresh('shortfalls')
  const q = useQuery({ queryKey: ['op', 'shortfalls', status], queryFn: () => ops.entitlements.allShortfalls(status), staleTime: 0, retry: false })
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-aura-text">{t('op.shortfalls.title')}</h1>
      <label>{t('common.status')} <select className="w-auto rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" value={status} onChange={(e) => setStatus(e.target.value)}>{['open', 'under_review', 'resolved'].map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
      <Section q={q}>
        {(d) => (d.items ?? []).length === 0 ? <p>{t('common.none')}</p> : (
          <div className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash overflow-x-auto"><table className="data-table"><caption className="sr-only">{t('op.shortfalls.title')}</caption>
            <thead><tr><th>{t('op.tenant')}</th><th>{t('op.shortfalls.requested')}</th><th>{t('op.shortfalls.available')}</th><th>{t('common.status')}</th><th /></tr></thead>
            <tbody>{(d.items ?? []).map((s) => (
              <tr key={s.id}><td><code>{s.id?.slice(0, 8)}</code></td><td>{s.requested}</td><td>{s.available}</td><td>{s.status ?? ''}{s.escalated ? ' · escalated' : ''}</td>
                <td>{s.status !== 'resolved' && (
                  <ActionButton platform label={t('op.shortfalls.resolve')} action="shortfall.resolve" title={t('op.shortfalls.resolve')}
                    fields={[{ name: 'status', label: t('common.status'), type: 'select', required: true, options: [{ value: 'under_review', label: 'under_review' }, { value: 'resolved', label: 'resolved' }] }, { name: 'resolution', label: t('op.shortfalls.resolution'), type: 'select', options: RES.map((r) => ({ value: r, label: r })) }, { name: 'ref', label: t('op.shortfalls.ref') }]}
                    validate={(v) => (v.status === 'resolved' && (!v.resolution || (v.resolution !== 'accepted_loss' && !v.ref)) ? 'op.err.resolution' : undefined)}
                    confirmLabel={() => t('op.shortfalls.resolve')}
                    run={(v, reason, key) => ops.entitlements.resolveShortfall(s.tenant_id ?? '', s.id ?? '', s.record_version ?? 0, { status: asEnum(v.status), reason, ...(v.resolution ? { resolution: asEnum(v.resolution) } : {}), ...(v.ref ? { disposition_ref: v.ref } : {}) }, key)} onDone={() => void refresh()} />
                )}</td></tr>
            ))}</tbody></table></div>
        )}
      </Section>
    </div>
  )
}
