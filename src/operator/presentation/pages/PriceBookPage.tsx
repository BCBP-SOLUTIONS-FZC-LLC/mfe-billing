import { useMsg } from '../../../shared/lib/i18n'
import { parseMajor, money } from '../../../shared/domain/money'
import { ActionButton } from '../components/ActionButton'
import { asEnum } from '../components/ActionDialog'
import { useOps } from '../features/queries'
import { useFormat } from '../../../shared/presentation/format'

export function PriceBookPage() {
  const t = useMsg()
  const ops = useOps()
  const f = useFormat()
  const iso = (s: string | undefined) => new Date(s ?? '').toISOString()
  const cur = (v: Readonly<Record<string, string>>) => (v.currency ?? '').toUpperCase()
  const priceOk = (v: Readonly<Record<string, string>>) => (/^[A-Za-z]{3}$/.test(v.currency ?? '') && parseMajor(v.amount ?? '', cur(v)) !== undefined ? undefined : 'op.err.amount')
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-aura-text">{t('op.price.title')}</h1>
      <p role="note" className="alert alert-info alert-soft text-aura-text">{t('op.price.noRead')}</p>
      <div className="flex gap-2">
        <ActionButton platform label={t('op.price.addRow')} variant="primary" action="pricebook.price" title={t('op.price.addRow')} summary={<p>{t('op.price.closes')}</p>}
          fields={[{ name: 'plan', label: t('upgrade.plan'), type: 'select', required: true, options: ['starter', 'pro', 'enterprise'].map((p) => ({ value: p, label: p })) }, { name: 'interval', label: t('upgrade.interval'), type: 'select', required: true, options: [{ value: 'month', label: t('interval.month') }, { value: 'year', label: t('interval.year') }] }, { name: 'currency', label: t('op.price.currency'), required: true }, { name: 'amount', label: t('op.price.unitAmount'), required: true }, { name: 'provider', label: t('op.sub.provider'), type: 'select', required: true, initial: 'stripe', options: [{ value: 'stripe', label: 'stripe' }, { value: 'manual', label: 'manual' }] }, { name: 'priceId', label: t('op.price.providerPriceId'), required: true }, { name: 'from', label: t('op.price.effectiveFrom'), type: 'datetime-local', required: true }]}
          validate={priceOk}
          confirmLabel={(v) => { const m = parseMajor(v.amount ?? '', cur(v)); return t('op.price.confirmRow', { plan: v.plan ?? '', amount: m ? f.money(money(m, cur(v))) : '' }) }}
          run={(v, reason, key) => ops.billing.addPrice({ plan: asEnum(v.plan), interval: asEnum(v.interval), currency: cur(v), unit_amount_minor: parseMajor(v.amount ?? '', cur(v)) ?? 0, provider: asEnum(v.provider), provider_price_id: v.priceId ?? '', effective_from: iso(v.from), reason }, key)} />
        <ActionButton platform label={t('op.price.addPack')} action="pricebook.pack" title={t('op.price.addPack')}
          fields={[{ name: 'code', label: t('op.price.packCode'), required: true }, { name: 'tokens', label: t('addons.tokens'), type: 'number', required: true }, { name: 'currency', label: t('op.price.currency'), required: true }, { name: 'amount', label: t('op.price.unitAmount'), required: true }, { name: 'provider', label: t('op.sub.provider'), type: 'select', required: true, initial: 'stripe', options: [{ value: 'stripe', label: 'stripe' }, { value: 'manual', label: 'manual' }] }, { name: 'priceId', label: t('op.price.providerPriceId'), required: true }, { name: 'cap', label: t('op.price.monthlyCap'), type: 'number' }, { name: 'active', label: t('op.price.active'), type: 'checkbox' }, { name: 'from', label: t('op.price.effectiveFrom'), type: 'datetime-local', required: true }]}
          validate={priceOk}
          confirmLabel={(v) => t('op.price.confirmPack', { code: v.code ?? '' })}
          run={(v, reason, key) => ops.billing.upsertPack({ pack_code: v.code ?? '', tokens: Number(v.tokens), currency: cur(v), amount_minor: parseMajor(v.amount ?? '', cur(v)) ?? 0, provider: asEnum(v.provider), provider_price_id: v.priceId ?? '', ...(v.cap ? { monthly_cap_tokens: Number(v.cap) } : {}), active: v.active === 'true', effective_from: iso(v.from), reason }, key)} />
      </div>
    </div>
  )
}
