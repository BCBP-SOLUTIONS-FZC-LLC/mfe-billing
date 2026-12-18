import { useState } from 'react'
import { useMsg } from '../../../shared/lib/i18n'
import { ActionButton } from '../components/ActionButton'
import { asEnum } from '../components/ActionDialog'
import { useOps } from '../features/queries'
import { useStoredIds } from '../features/storedIds'
import { isUuid } from '../../domain/rules'
import type * as B from '../../../shared/infrastructure/api/generated/billing'

const MAX_BYTES = 1024 * 1024
/** Parses the JSON record `cmd/certify` writes: size-limited and shape-checked; never evaluated. */
export function parseCertification(text: string): Omit<B.CertificationRequest, 'reason'> | string {
  if (text.length > MAX_BYTES) return 'op.cert.tooBig'
  let j: unknown
  try { j = JSON.parse(text) } catch { return 'op.cert.notJson' }
  if (!j || typeof j !== 'object') return 'op.cert.notJson'
  const o = j as Record<string, unknown>
  for (const k of ['provider', 'adapter_version', 'suite_version']) if (typeof o[k] !== 'string' || o[k] === '') return 'op.cert.badShape'
  if (!Array.isArray(o.results)) return 'op.cert.badShape'
  return o as unknown as Omit<B.CertificationRequest, 'reason'>
}

export function CertificationsPage() {
  const t = useMsg()
  const ops = useOps()
  const ids = useStoredIds('certs')
  const [rec, setRec] = useState<Omit<B.CertificationRequest, 'reason'> | undefined>()
  const [err, setErr] = useState<string | undefined>()
  const [target, setTarget] = useState('')
  const [last, setLast] = useState<B.CertificationView | undefined>()
  async function onFile(f: File | undefined) {
    setRec(undefined); setErr(undefined)
    if (!f) return
    if (f.size > MAX_BYTES) return setErr('op.cert.tooBig')
    const r = parseCertification(await f.text())
    if (typeof r === 'string') setErr(r)
    else setRec(r)
  }
  const results = rec?.results ?? []
  const passed = results.filter((r) => r.passed).length
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-aura-text">{t('op.cert.title')}</h1>
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="cs-h">
        <h2 id="cs-h" className="text-base font-semibold text-aura-text">{t('op.cert.submit')}</h2>
        <input type="file" accept="application/json,.json" aria-label={t('op.cert.file')} onChange={(e) => void onFile(e.target.files?.[0])} />
        {err && <p role="alert" className="text-status-error">{t(err)}</p>}
        {rec && (
          <div className="space-y-2">
            <p>{rec.provider} · {rec.adapter_version} · {rec.suite_version} · {t('op.cert.passFail', { pass: passed, fail: results.length - passed })}</p>
            <ActionButton platform label={t('op.cert.submit')} variant="primary" action="certification.submit" title={t('op.cert.submit')} fields={[]} confirmLabel={() => t('op.cert.submit')}
              run={(_v, reason, key) => ops.billing.submitCertification({ ...rec, reason }, key)} onDone={(c) => { setLast(c); if (c.id) ids.add(c.id) }} />
          </div>
        )}
        {last?.id && <p role="status">{t('op.cert.submitted')} <code>{last.id}</code></p>}
      </section>
      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="cr-h">
        <h2 id="cr-h" className="text-base font-semibold text-aura-text">{t('op.cert.reviewRevoke')}</h2>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-aura-text"><span className="text-sm font-medium text-aura-text">{t('op.cert.id')}</span>
          <input className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" list="cert-ids" value={target} onChange={(e) => setTarget(e.target.value.trim())} />
          <datalist id="cert-ids">{ids.ids.map((i) => <option key={i} value={i} />)}</datalist></label>
        <div className="flex gap-2">
          {/* Who holds pci_owner_reviewer is not visible to the UI (COM-FE-Q12): the server decides and its 403 is explained. */}
          <ActionButton platform label={t('op.cert.review')} action="certification.review" title={t('op.cert.review')} disabled={!isUuid(target)}
            fields={[{ name: 'decision', label: t('op.cert.decision'), type: 'select', required: true, options: [{ value: 'approve', label: 'approve' }, { value: 'reject', label: 'reject' }] }]}
            confirmLabel={(v) => t('op.sub.sagaConfirm', { action: v.decision ?? '' })} run={(v, reason, key) => ops.billing.reviewCertification(target, { decision: asEnum(v.decision), reason }, key)} />
          <ActionButton platform label={t('op.cert.revoke')} variant="error" action="certification.revoke" title={t('op.cert.revoke')} fields={[]} confirmLabel={() => t('op.cert.revoke')} run={(_v, reason, key) => ops.billing.revokeCertification(target, reason, key)} />
        </div>
        <p className="text-sm">{t('op.cert.note')}</p>
      </section>
    </div>
  )
}
