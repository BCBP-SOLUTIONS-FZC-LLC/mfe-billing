import { useRef, useState } from 'react'
import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../../shared/lib/i18n'
import { Money } from '../../../shared/presentation/components/Money'
import { ProblemPanel } from '../../../shared/presentation/components/ProblemPanel'
import { formatMoney, money } from '../../../shared/domain/money'
import { intentKeys } from '../../../shared/domain/idempotency'
import { trialLayout } from '../../domain/rules'
import type { Purchase, TokenPack } from '../../domain/types'
import { Section } from '../../../shared/presentation/components/Section'
import { PurchaseTracker } from '../components/PurchaseTracker'
import { useServices } from '../features/services'
import { useAddonPurchases, useReadOnly, useSubscription, useTokenPacks, useUsage } from '../features/queries'
import { useCommand } from '../features/useCommand'
import { AiQuotaBanner } from '../components/AiQuotaBanner'

const REASONS = ['owner_only', 'not_active', 'trial_inactive', 'unlimited_quota', 'collection_paused', 'not_available']

export function AddOnsPage({ hostedAllowList }: { hostedAllowList?: readonly string[] }) {
  const t = useMsg()
  const { locale } = useLocale()
  const { billing } = useServices()
  const readOnly = useReadOnly()
  const sub = useSubscription()
  const packs = useTokenPacks()
  const usage = useUsage()
  const history = useAddonPurchases()
  const [pack, setPack] = useState<TokenPack | undefined>()
  const [qty, setQty] = useState(1)
  const [accepted, setAccepted] = useState(false)
  const [tracked, setTracked] = useState<{ purchase: Purchase; limitBefore: number | null } | undefined>()
  const keys = useRef(intentKeys())
  const buy = useCommand()
  const canBuyPaid = sub.data?.actions.has('buy_token_addon') === true
  const trial = sub.data ? trialLayout(sub.data) : false

  async function submit() {
    if (!pack) return
    // L0: the limit read BEFORE the purchase (spec §2.5).
    const limitBefore = usage.data?.tokens.limit ?? null
    const key = keys.current.for(`${pack.code}:${qty}`)
    const r = await buy.run(() => billing.buyAddon({ packCode: pack.code, quantity: qty }, key))
    if (r) setTracked({ purchase: r.purchase, limitBefore })
  }

  return (
    <div className="space-y-6">
      <AiQuotaBanner />
      <h1 className="text-xl font-semibold text-aura-text">{t('addons.title')}</h1>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Section q={packs}>
          {(c) => {
            if (c.state === 'off') return <p role="status">{t('addons.off')}</p>
            const gateOk = trial ? c.eligible : c.eligible && canBuyPaid
            return (
              <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-3" aria-labelledby="packs-h">
                <h2 id="packs-h" className="text-base font-semibold text-aura-text">{t('addons.packs')}</h2>
                <p className="text-sm">{t('addons.order')}</p>
                {!c.eligible && <p role="status" className="alert alert-info alert-soft">{t(REASONS.includes(c.ineligibleReason ?? '') ? `addons.reason.${c.ineligibleReason}` : 'addons.reason.not_available')}</p>}
                {c.eligible && !trial && !canBuyPaid && <p role="status" className="alert alert-info alert-soft">{t('addons.reason.not_active')}</p>}
                {c.trialCap && <p>{t('addons.trialCap', { max: c.trialCap.maxPacks ?? 0, amount: c.trialCap.maxAmountMinor !== undefined ? formatMoney(money(c.trialCap.maxAmountMinor, 'USD'), locale) : '', used: c.trialCap.usedPacks ?? 0 })}</p>}
                {c.monthlyCapRemainingTokens !== undefined && <p>{t('addons.monthlyCap', { n: new Intl.NumberFormat().format(c.monthlyCapRemainingTokens) })}</p>}
                {gateOk && !tracked && (
                  <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
                    <fieldset className="space-y-2">
                      <legend className="sr-only">{t('addons.packs')}</legend>
                      {c.items.map((p) => (
                        <label key={p.code} className="flex items-center gap-2">
                          <input type="radio" name="pack" className="radio" checked={pack?.code === p.code} onChange={() => { setPack(p); setAccepted(false) }} />
                          <span>{t('addons.packLabel', { tokens: new Intl.NumberFormat().format(p.tokens) })}</span> <Money value={p.price} />
                        </label>
                      ))}
                    </fieldset>
                    <label>{t('addons.quantity')} <input className="w-24 rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" type="number" min={1} max={100} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(100, Math.trunc(Number(e.target.value)) || 1)))} /></label>
                    {pack && <p>{t('addons.total')} <strong>{formatMoney(money(pack.price.amountMinor * qty, pack.price.currency), locale)}</strong></p>}
                    <ul className="list-disc pl-5 text-sm">
                      <li>{t('addons.terms.nonRefundable')}</li>
                      <li>{t('addons.terms.usable')}</li>
                      <li>{t('addons.terms.expires', { months: c.terms.expiresAfterMonths })}</li>
                    </ul>
                    <label className="flex items-center gap-2"><input type="checkbox" className="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} /> {t('addons.terms.accept')}</label>
                    {buy.error && (buy.unknownOutcome ? <p role="alert" className="alert alert-warning">{t('purchase.unknownOutcome')}</p> : <ProblemPanel error={buy.error} context="addons" />)}
                    <button type="submit" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" disabled={!pack || !accepted || buy.busy || readOnly}>{pack ? t('addons.buyAmount', { amount: formatMoney(money(pack.price.amountMinor * qty, pack.price.currency), locale) }) : t('addons.buy')}</button>
                  </form>
                )}
                {tracked && <PurchaseTracker kind="addon" purchaseId={tracked.purchase.id} initial={tracked.purchase} limitBefore={tracked.limitBefore} {...(hostedAllowList ? { hostedAllowList } : {})} />}
              </section>
            )
          }}
        </Section>
        <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="ap-h">
          <h2 id="ap-h" className="text-base font-semibold text-aura-text">{t('addons.purchases')}</h2>
          <p className="text-sm">{t('addons.expiryNote')}</p>
          <Section q={history}>
            {(d) => {
              const rows = d.pages.flatMap((p) => p.items)
              return rows.length === 0 ? <p>{t('common.none')}</p> : (
                <div className="overflow-x-auto"><table className="data-table">
                  <caption className="sr-only">{t('addons.purchases')}</caption>
                  <thead><tr><th>{t('common.date')}</th><th>{t('addons.pack')}</th><th>{t('addons.tokens')}</th><th>{t('common.amount')}</th><th>{t('common.status')}</th></tr></thead>
                  <tbody>{rows.map((r) => <tr key={r.id}><td>{r.createdAt ? new Date(r.createdAt).toLocaleDateString(locale) : '—'}</td><td>{r.packCode ?? '—'}</td><td>{r.tokensTotal !== undefined ? new Intl.NumberFormat().format(r.tokensTotal) : '—'}</td><td><Money value={r.amount} /></td><td>{t(`purchaseStatus.${r.status}`)}</td></tr>)}</tbody>
                </table></div>
              )
            }}
          </Section>
          {history.hasNextPage && <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => void history.fetchNextPage()}>{t('common.loadMore')}</button>}
        </section>
      </div>
    </div>
  )
}
