import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../../shared/lib/i18n'
import { Section } from '../../../shared/presentation/components/Section'
import { useHistory } from '../features/queries'

export function HistoryPage() {
  const t = useMsg()
  const { locale } = useLocale()
  const q = useHistory()
  const label = (prefix: string, v: string | undefined) => (v ? (t(`${prefix}.${v}`) !== `${prefix}.${v}` ? t(`${prefix}.${v}`) : v) : '—')
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-aura-text">{t('history.title')}</h1>
      <Section q={q}>
        {(d) => {
          const rows = d.pages.flatMap((p) => p.items)
          return rows.length === 0 ? <p>{t('common.none')}</p> : (
            <div className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash overflow-x-auto"><table className="data-table">
              <caption className="sr-only">{t('history.title')}</caption>
              <thead><tr><th>{t('common.date')}</th><th>{t('history.status')}</th><th>{t('history.plan')}</th><th>{t('history.seats')}</th><th>{t('history.cause')}</th><th>{t('history.actor')}</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.at}-${i}`}>
                    <td>{r.at ? new Date(r.at).toLocaleString(locale) : '—'}</td>
                    <td>{label('status', r.fromStatus)} → {label('status', r.toStatus)}</td>
                    <td>{r.fromPlan ?? '—'} → {r.toPlan ?? '—'}</td>
                    <td>{r.fromSeats ?? '—'} → {r.toSeats ?? '—'}</td>
                    <td>{label('cause', r.cause)}</td>
                    <td>{r.actor ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )
        }}
      </Section>
      {q.hasNextPage && <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => void q.fetchNextPage()}>{t('common.loadMore')}</button>}
    </div>
  )
}
