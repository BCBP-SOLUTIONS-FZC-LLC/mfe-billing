import { Link, useSearchParams } from 'react-router-dom'
import { useHasPermission } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../../shared/lib/i18n'
import { LimitMeter } from '../../../shared/presentation/components/LimitMeter'
import { useFormat } from '../../../shared/presentation/format'
import { useUsage } from '../features/queries'

/**
 * Context banner for deep links from the AI screens (`?from=ai-quota`): why generation stopped, when the period
 * resets (UM-T1 `period.end`, never computed here), the token meter, and the way out. Owners and admins
 * (`manage:subscription`) get the buy and upgrade links; everyone else is told who to ask. Cosmetic: it adds no
 * action the page does not already offer, and shows nothing without the parameter.
 */
export function AiQuotaBanner() {
  const t = useMsg()
  const f = useFormat()
  const [params] = useSearchParams()
  const usage = useUsage()
  const mayBuy = useHasPermission('manage', 'subscription')
  if (params.get('from') !== 'ai-quota') return null
  const u = usage.data
  const reset = u?.period ? f.dateUtc(u.period.end) : undefined
  return (
    <section role="status" aria-label={t('aiQuota.banner')} className="space-y-2 rounded-lg border border-aura-border bg-aura-surface px-4 py-3 text-sm text-aura-text">
      <p>{t('aiQuota.banner')}</p>
      {reset && <p>{t('usage.resets', { date: reset })} {t('aiQuota.resumes')}</p>}
      {u && <LimitMeter label={t('limit.tokens')} used={u.tokens.used} limit={u.tokens.limit} status={u.tokens.status} />}
      {mayBuy ? (
        <p>
          <Link className="link" to="/billing/add-ons">{t('usage.buyTokens')}</Link> · <Link className="link" to="/billing?change=1">{t('usage.upgrade')}</Link>
        </p>
      ) : (
        <p>{t('aiQuota.askAdmin')}</p>
      )}
    </section>
  )
}
