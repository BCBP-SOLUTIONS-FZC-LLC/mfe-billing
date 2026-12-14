import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../../shared/lib/i18n'
import { Section } from '../../../shared/presentation/components/Section'
import { Money } from '../../../shared/presentation/components/Money'
import { formatMoney, money, parseMajor } from '../../../shared/domain/money'
import { fromWire as mMoney } from '../../../shared/domain/money'
import { refundCategories } from '../../domain/rules'
import { ActionButton } from '../components/ActionButton'
import { asEnum } from '../components/ActionDialog'
import { useOps, useOpsQuery, useRefresh, useTenant } from '../features/queries'

export function InvoicesPage() {
  const t = useMsg()
  const { locale } = useLocale()
  const ops = useOps()
  const { tenantId } = useTenant()
  const refresh = useRefresh('invoices', tenantId)
  const q = useOpsQuery(['invoices', tenantId], () => ops.billing.listInvoices(tenantId))
  const cur = q.data?.items?.[0]?.amount_due?.currency ?? 'USD'
  const amountField = { name: 'amount', label: t('op.inv.amount', { currency: cur }), required: true, hint: t('op.inv.amountHint') }
  const amountOk = (v: Readonly<Record<string, string>>) => (parseMajor(v.amount ?? '', cur) === undefined ? 'op.err.amount' : undefined)
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <ActionButton label={t('op.inv.adjust')} action="invoice.adjustment" title={t('op.inv.adjust')}
          summary={<p>{t('op.inv.adjustNote')}</p>}
          fields={[{ name: 'kind', label: t('op.inv.kind'), type: 'select', required: true, options: [{ value: 'credit', label: t('op.inv.credit') }, { value: 'debit', label: t('op.inv.debit') }] }, amountField, { name: 'description', label: t('op.inv.description'), required: true }]}
          validate={amountOk}
          confirmLabel={(v) => { const m = parseMajor(v.amount ?? '', cur); return t('op.inv.adjustConfirm', { kind: v.kind ?? '', amount: m ? formatMoney(money(m, cur), locale) : '' }) }}
          run={(v, reason, key) => ops.billing.adjustment(tenantId, { kind: asEnum(v.kind), amount: { amount_minor: parseMajor(v.amount ?? '', cur) ?? 0, currency: cur }, description: v.description, reason }, key)} onDone={() => void refresh()} />
      </div>
      <Section q={q}>
        {(d) => (d.items ?? []).length === 0 ? <p>{t('common.none')}</p> : (
          <div className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash overflow-x-auto"><table className="data-table"><caption className="sr-only">{t('invoices.list')}</caption>
            <thead><tr><th>{t('invoices.number')}</th><th>{t('op.inv.kind')}</th><th>{t('common.status')}</th><th>{t('invoices.due')}</th><th>{t('invoices.paid')}</th><th /></tr></thead>
            <tbody>{(d.items ?? []).map((i) => (
              <tr key={i.invoice_id}>
                <td>{i.number ?? i.invoice_id} {i.status === 'draft' && <span className="badge badge-warning">{t('op.inv.held')}</span>}</td><td>{i.kind}</td><td>{i.status}</td>
                <td><Money value={mMoney(i.amount_due)} /></td><td><Money value={mMoney(i.amount_paid)} /></td>
                <td className="space-x-1">
                  {i.status === 'paid' && (
                    <ActionButton label={t('op.inv.refund')} variant="error" action="invoice.refund" title={t('op.inv.refund')}
                      fields={[{ name: 'category', label: t('op.inv.category'), type: 'select', required: true, options: refundCategories(i.kind).map((c) => ({ value: c, label: c })) }, amountField]}
                      validate={amountOk}
                      confirmLabel={(v) => { const m = parseMajor(v.amount ?? '', cur); return t('op.inv.refundConfirm', { amount: m ? formatMoney(money(m, cur), locale) : '' }) }}
                      run={(v, reason, key) => ops.billing.refund(tenantId, { invoice_id: i.invoice_id ?? '', amount: { amount_minor: parseMajor(v.amount ?? '', cur) ?? 0, currency: cur }, category: asEnum(v.category), reason }, key)} onDone={() => void refresh()} />
                  )}
                  {i.status === 'draft' && (
                    <ActionButton label={t('op.inv.dispose')} action="invoice.disposition" title={t('op.inv.dispose')}
                      fields={[{ name: 'action', label: t('op.sub.action'), type: 'select', required: true, options: [{ value: 'finalize', label: 'finalize' }, { value: 'void', label: 'void' }] }]}
                      confirmLabel={(v) => t('op.sub.sagaConfirm', { action: v.action ?? '' })}
                      run={(v, reason, key) => ops.billing.disposition(tenantId, i.invoice_id ?? '', { action: asEnum(v.action), reason }, key)} onDone={() => void refresh()} />
                  )}
                </td>
              </tr>
            ))}</tbody></table></div>
        )}
      </Section>
    </div>
  )
}
