import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../../shared/lib/i18n'
import { Money } from '../../../shared/presentation/components/Money'
import { ProblemPanel } from '../../../shared/presentation/components/ProblemPanel'
import { intentKeys, newIdempotencyKey } from '../../../shared/domain/idempotency'
import { isHostedUrl } from '../../../shared/domain/hosted'
import { redirectToProvider, toHostedUrl } from '../../../shared/lib/hostedRedirect'
import { hiddenInReadOnly } from '../../domain/rules'
import type { BillingContact } from '../../domain/types'
import { ActionGate } from '../components/ActionGate'
import { Section } from '../../../shared/presentation/components/Section'
import { useServices } from '../features/services'
import { useContact, useInvoices, usePaymentMethods, useQueryClient, useReadOnly, useSubscription, useTenantId } from '../features/queries'
import { useCommand } from '../features/useCommand'

export function InvoicesPage({ hostedAllowList }: { hostedAllowList?: readonly string[] }) {
  const t = useMsg()
  const { locale } = useLocale()
  const readOnly = useReadOnly()
  const sub = useSubscription()
  const pm = usePaymentMethods()
  const contact = useContact()
  const [params, setParams] = useSearchParams()
  const filters = { ...(params.get('status') ? { status: params.get('status') as string } : {}), ...(params.get('kind') ? { kind: params.get('kind') as string } : {}) }
  const invoices = useInvoices(filters)
  const { billing } = useServices()
  const qc = useQueryClient()
  const tid = useTenantId()
  const card = useCommand()
  const react = useCommand()
  const [editing, setEditing] = useState(false)
  const s = sub.data

  async function updateCard() {
    const r = await card.run(() => billing.createCardSetup(newIdempotencyKey()))
    const url = r && toHostedUrl(r.setupUrl, hostedAllowList)
    if (url) redirectToProvider(url)
    else if (r) card.clear()
  }
  async function reactivate() {
    const r = await react.run(() => billing.reactivate({}, newIdempotencyKey()))
    const url = r && toHostedUrl(r.paymentUrl, hostedAllowList)
    if (url) redirectToProvider(url)
  }
  const setFilter = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }) }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold text-aura-text">{t('invoices.title')}</h1>

      {s && (s.status === 'past_due' || s.status === 'cancelled') && (
        <section id="reactivate" className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="rea-h">
          <h2 id="rea-h" className="text-base font-semibold text-aura-text">{s.status === 'past_due' ? t('invoices.pastDue') : t('invoices.cancelled')}</h2>
          {s.status === 'past_due' && s.pastDueSince && <p>{t('invoices.lastFailed', { date: new Date(s.pastDueSince).toLocaleDateString(locale) })}</p>}
          <ActionGate sub={s} action="reactivate">{(p) => <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" {...p} disabled={p.disabled || react.busy} onClick={() => void reactivate()}>{s.status === 'past_due' ? t('invoices.payNow') : t('invoices.reactivate')}</button>}</ActionGate>
          {react.error && <ProblemPanel error={react.error} context="reactivate" />}
        </section>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section id="payment" className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="pm-h">
          <h2 id="pm-h" className="text-base font-semibold text-aura-text">{t('invoices.paymentMethod')}</h2>
          <Section q={pm}>
            {(m) => m.items.length === 0 ? <p>{s?.provider === 'manual' ? t('invoices.invoicedByUs') : t('common.none')}</p> : (
              <ul>{m.items.map((c) => {
                const soon = c.expYear !== undefined && c.expMonth !== undefined && new Date(c.expYear, c.expMonth, 0).getTime() - Date.now() < 60 * 86_400_000
                return <li key={c.id}>{c.brand} •••• {c.last4} {c.expMonth !== undefined && `${String(c.expMonth).padStart(2, '0')}/${c.expYear}`} {c.isDefault && <span className="badge">{t('invoices.default')}</span>} {soon && <span className="badge badge-warning">{t('invoices.expiresSoon')}</span>}</li>
              })}</ul>
            )}
          </Section>
          {s && !(readOnly && hiddenInReadOnly('update_payment_method')) && (
            <ActionGate sub={s} action="update_payment_method">{(p) => <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" {...p} disabled={p.disabled || card.busy} onClick={() => void updateCard()}>{t('invoices.updateCard')}</button>}</ActionGate>
          )}
          {card.error && <ProblemPanel error={card.error} context="card" />}
        </section>

        <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="bc-h">
          <h2 id="bc-h" className="text-base font-semibold text-aura-text">{t('invoices.contact')}</h2>
          <Section q={contact}>
            {(c) => editing ? <ContactForm initial={c} onDone={() => { setEditing(false); void qc.invalidateQueries({ queryKey: ['contact', tid] }) }} /> : (
              <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-1 [&>dd]:break-words">
                <dt>{t('contact.name')}</dt><dd>{c.name ?? '—'}</dd>
                <dt>{t('contact.email')}</dt><dd>{c.email ?? '—'}</dd>
                <dt>{t('contact.company')}</dt><dd>{c.company ?? '—'}</dd>
                <dt>{t('contact.country')}</dt><dd>{c.country ?? '—'}</dd>
                <dt>{t('contact.taxId')}</dt><dd>{c.taxId ?? '—'}</dd>
              </dl>
            )}
          </Section>
          {s && !editing && !(readOnly && hiddenInReadOnly('edit_billing_contact')) && <ActionGate sub={s} action="edit_billing_contact">{(p) => <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--shell-info-bg,#0b7893)] bg-[var(--shell-info-bg,#0b7893)] px-3 py-1.5 text-sm font-medium text-white transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50" {...p} onClick={() => setEditing(true)}>{t('invoices.editContact')}</button>}</ActionGate>}
        </section>
      </div>

      <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="inv-h">
        <h2 id="inv-h" className="text-base font-semibold text-aura-text">{t('invoices.list')}</h2>
        <div className="flex gap-2">
          <label>{t('common.status')} <select className="w-auto rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" value={params.get('status') ?? ''} onChange={(e) => setFilter('status', e.target.value)}><option value="">{t('common.all')}</option>{['open', 'paid', 'void', 'uncollectible'].map((x) => <option key={x} value={x}>{t(`invoiceStatus.${x}`)}</option>)}</select></label>
        </div>
        <Section q={invoices}>
          {(d) => {
            const rows = d.pages.flatMap((p) => p.items)
            return rows.length === 0 ? <p>{t('common.none')}</p> : (
              <div className="overflow-x-auto"><table className="data-table">
                <caption className="sr-only">{t('invoices.list')}</caption>
                <thead><tr><th>{t('invoices.number')}</th><th>{t('common.status')}</th><th>{t('invoices.due')}</th><th>{t('invoices.paid')}</th><th>{t('common.date')}</th><th /></tr></thead>
                <tbody>{rows.map((i) => (
                  <tr key={i.id}>
                    <td>{i.number ?? i.id}</td>
                    <td>{t(`invoiceStatus.${i.status}`) === `invoiceStatus.${i.status}` ? i.status : t(`invoiceStatus.${i.status}`)}</td>
                    <td><Money value={i.amountDue} /></td><td><Money value={i.amountPaid} /></td>
                    <td>{i.issuedAt ? new Date(i.issuedAt).toLocaleDateString(locale) : '—'}</td>
                    <td>{i.hostedInvoiceUrl && isHostedUrl(i.hostedInvoiceUrl, hostedAllowList) && <a className="link" target="_blank" rel="noopener noreferrer" href={i.hostedInvoiceUrl}>{t('invoices.view')}</a>}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )
          }}
        </Section>
        {invoices.hasNextPage && <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => void invoices.fetchNextPage()}>{t('common.loadMore')}</button>}
      </section>
    </div>
  )
}

function ContactForm({ initial, onDone }: { initial: BillingContact; onDone: () => void }) {
  const t = useMsg()
  const { billing } = useServices()
  const [v, setV] = useState({ name: initial.name ?? '', email: initial.email ?? '', company: initial.company ?? '', country: initial.country ?? '', taxId: initial.taxId ?? '' })
  const cmd = useCommand()
  const keys = useRef(intentKeys())
  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email) && v.email.length <= 254 && /^([A-Za-z]{2})?$/.test(v.country) && /^[A-Za-z0-9-]{0,64}$/.test(v.taxId)
  async function save() {
    const r = await cmd.run(() => billing.updateContact({ name: v.name, email: v.email, company: v.company, country: v.country.toUpperCase(), taxId: v.taxId, recordVersion: initial.recordVersion ?? 0 }, keys.current.for(JSON.stringify([v, initial.recordVersion ?? 0]))))
    if (r) { keys.current.reset(); onDone() }
  }
  const field = (k: keyof typeof v, label: string, type = 'text') => (
    <label className="flex flex-col gap-1.5 text-sm font-medium text-aura-text"><span className="text-sm font-medium text-aura-text">{label}</span><input className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" type={type} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
  )
  const conflict = cmd.error?.code === 'OPTIMISTIC_LOCK_CONFLICT'
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void save() }}>
      {field('name', t('contact.name'))}{field('email', t('contact.email'), 'email')}<p className="text-sm">{t('contact.emailNote')}</p>
      {field('company', t('contact.company'))}{field('country', t('contact.country'))}{field('taxId', t('contact.taxId'))}
      {cmd.error && <ProblemPanel error={cmd.error} context="contact" />}
      {conflict && <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={onDone}>{t('contact.reload')}</button>}
      <button type="submit" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" disabled={!valid || cmd.busy}>{t('common.save')}</button>
      <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={onDone}>{t('common.cancel')}</button>
    </form>
  )
}
