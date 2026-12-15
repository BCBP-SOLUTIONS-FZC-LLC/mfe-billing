import { useRef, useState } from 'react'
import { useMsg } from '../../../shared/lib/i18n'
import { Money } from '../../../shared/presentation/components/Money'
import { ProblemPanel } from '../../../shared/presentation/components/ProblemPanel'
import { intentKeys } from '../../../shared/domain/idempotency'
import { redirectToProvider, toHostedUrl } from '../../../shared/lib/hostedRedirect'
import { minSeats } from '../../domain/rules'
import { PLAN_CATALOGUE } from '../../domain/planCatalogue'
import type { Money as M } from '../../../shared/domain/money'
import { Section } from '../../../shared/presentation/components/Section'
import { useServices } from '../features/services'
import { useSeatUsage, useSubscription } from '../features/queries'
import { useCommand } from '../features/useCommand'

export function StartSubscriptionPage({ hostedAllowList }: { hostedAllowList?: readonly string[] }) {
  const t = useMsg()
  const { billing } = useServices()
  const sub = useSubscription()
  const seats = useSeatUsage()
  const [plan, setPlan] = useState('pro')
  const [interval, setInterval] = useState<'month' | 'year'>('month')
  // What the user has typed. It is only raised to the minimum on blur and on submit, so the field can be cleared and retyped.
  const [raw, setRaw] = useState<string | undefined>()
  const [price, setPrice] = useState<M | undefined>()
  const [url, setUrl] = useState<string | undefined>()
  const keys = useRef(intentKeys())
  const cmd = useCommand()
  const min = seats.data ? minSeats(seats.data) : 1
  const typed = Number(raw)
  const count = raw === undefined || !Number.isFinite(typed) ? min : Math.max(Math.trunc(typed), min)

  async function continueToPay() {
    const r = await cmd.run(() => billing.startCheckout({ plan, interval, seats: count }, keys.current.for(`${plan}:${interval}:${count}`)))
    if (!r) return
    setPrice(r.price)
    const hosted = toHostedUrl(r.checkoutUrl, hostedAllowList)
    if (!hosted) return cmd.clear()
    setUrl(hosted)
  }
  const already = cmd.error?.code === 'SUBSCRIPTION_ALREADY_EXISTS'
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-aura-text">{t('upgrade.title')}</h1>
      <Section q={sub}>
        {(x) => !x.actions.has('start_subscription') ? <p role="status">{t('upgrade.notAvailable')}</p> : (
          <form className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-3" onSubmit={(e) => { e.preventDefault(); void continueToPay() }}>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-aura-text"><span className="text-sm font-medium text-aura-text">{t('upgrade.plan')}</span>
              <select className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" value={plan} onChange={(e) => { setPlan(e.target.value); setUrl(undefined) }}>{Object.keys(PLAN_CATALOGUE).map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
            <fieldset><legend className="text-sm font-medium text-aura-text">{t('upgrade.interval')}</legend>
              {(['month', 'year'] as const).map((i) => <label key={i} className="mr-4"><input type="radio" className="radio" checked={interval === i} onChange={() => { setInterval(i); setUrl(undefined) }} /> {t(`interval.${i}`)}</label>)}</fieldset>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-aura-text"><span className="text-sm font-medium text-aura-text">{t('upgrade.seats')}</span>
              <input type="number" className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" min={min} value={raw ?? String(min)} onChange={(e) => { setRaw(e.target.value); setUrl(undefined) }} onBlur={() => setRaw(String(count))} /></label>
            <p className="text-sm">{t('upgrade.seatsMin', { n: min })}</p>
            <p role="note" className="alert alert-warning alert-soft">{t('upgrade.addressWarning')}</p>
            {price && <p>{t('upgrade.price')} <Money value={price} /></p>}
            {cmd.error && (already ? <p role="status">{t('upgrade.alreadyExists')}</p> : <ProblemPanel error={cmd.error} context="upgrade" />)}
            {url ? (
              <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" onClick={() => { const h = toHostedUrl(url, hostedAllowList); if (h) redirectToProvider(h) }}>{t('upgrade.payWithStripe')}</button>
            ) : (
              <button type="submit" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" disabled={cmd.busy}>{t('upgrade.continue')}</button>
            )}
          </form>
        )}
      </Section>
    </div>
  )
}
