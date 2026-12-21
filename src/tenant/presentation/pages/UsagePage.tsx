import { Link } from 'react-router-dom'
import { useMsg } from '../../../shared/lib/i18n'
import { LimitMeter } from '../../../shared/presentation/components/LimitMeter'
import { Section } from '../../../shared/presentation/components/Section'
import { useUsage } from '../features/queries'
import { AiQuotaBanner } from '../components/AiQuotaBanner'
import { useFormat } from '../../../shared/presentation/format'

export function UsagePage() {
  const t = useMsg()
  const f = useFormat()
  const usage = useUsage()
  const d = (iso: string) => f.dateUtc(iso)
  return (
    <div className="space-y-6">
      <AiQuotaBanner />
      <h1 className="text-xl font-semibold text-aura-text">{t('usage.title')}</h1>
      <Section q={usage} context="usage">
        {(u) => (
          <>
            {u.period && <p>{u.period.kind === 'conversion_split' ? t('usage.sinceUpgrade', { date: d(u.period.start) }) : t('usage.resets', { date: d(u.period.end) })} <span className="text-sm text-aura-muted">{t('usage.utc')}</span></p>}
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="tok-h">
                <h2 id="tok-h" className="sr-only">{t('limit.tokens')}</h2>
                <LimitMeter label={t('limit.tokens')} used={u.tokens.used} limit={u.tokens.limit} status={u.tokens.status} {...(u.tokens.planQuota && u.tokens.addon ? { split: { planUsed: u.tokens.planQuota.used, addonUsed: u.tokens.addon.used } } : {})} />
                {u.tokens.planQuota && u.tokens.addon && (
                  <p className="text-sm">{t('usage.split', { plan: f.number(u.tokens.planQuota.used), addon: f.number(u.tokens.addon.used), left: f.number(u.tokens.addon.balanceRemaining) })}</p>
                )}
                {u.tokens.status === 'exceeded' && <p role="status" className="alert alert-error alert-soft">{t('usage.exceeded', { date: u.period ? d(u.period.end) : '' })} <Link className="link" to="/billing/add-ons">{t('usage.buyTokens')}</Link> · <Link className="link" to="/billing?change=1">{t('usage.upgrade')}</Link></p>}
              </section>
              <section className="rounded-[18px] border border-white/70 bg-aura-surface shadow-dash p-5 space-y-2" aria-labelledby="api-h">
                <h2 id="api-h" className="sr-only">{t('limit.apiRequests')}</h2>
                <LimitMeter label={t('limit.apiRequests')} used={u.api.used} limit={u.api.limit} status={u.api.status} />
                {u.api.rateLimitRps !== undefined && <p className="text-sm">{t('limit.perSecond', { n: u.api.rateLimitRps })}</p>}
                {u.api.sampledAt && <p className="text-sm text-aura-muted">{t('usage.sampledAt', { at: f.time(u.api.sampledAt) })}</p>}
              </section>
            </div>
            {u.modelTier && <p>{t('limit.modelTier')}: <span className="capitalize">{u.modelTier}</span></p>}
            {u.ingestLagSeconds > 300 && <p role="status" className="text-sm">{t('usage.lag')}</p>}
            {(u.tokens.activation?.active === false || u.api.activation?.active === false) && <p role="status" className="text-sm">{t('usage.activating')}</p>}
          </>
        )}
      </Section>
    </div>
  )
}
