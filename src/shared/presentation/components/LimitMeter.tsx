import { meterState } from '../../domain/meter'
import { useMsg } from '../../lib/i18n'
import type { MeterStatus } from '../../domain/meter'
import { useFormat } from '../format'

export interface LimitMeterProps {
  readonly label: string
  readonly used: number
  /** null = unlimited (COM-UX-7): the word, never a percentage. */
  readonly limit: number | null
  readonly status?: MeterStatus
  /** Plan then add-on split for tokens. */
  readonly split?: { readonly planUsed: number; readonly addonUsed: number }
}

export function LimitMeter({ label, used, limit, status, split }: LimitMeterProps) {
  const t = useMsg()
  const fmt = useFormat().number
  const state = status && status !== 'unknown' ? status : meterState(used, limit)
  const text = limit === null ? t('meter.usedUnlimited', { used: fmt(used) }) : t('meter.usedOf', { used: fmt(used), limit: fmt(limit) })
  const pct = limit === null || limit <= 0 ? 0 : Math.min(100, Math.round((used / limit) * 100))
  const planPct = limit && split ? Math.min(100, Math.round((split.planUsed / limit) * 100)) : pct
  const addonPct = limit && split ? Math.min(100 - planPct, Math.round((split.addonUsed / limit) * 100)) : 0
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{label}</span>
        <span className="text-sm" data-testid="meter-text">{text}</span>
      </div>
      {limit === null ? (
        <p className="text-sm text-aura-muted">{t('meter.unlimited')}</p>
      ) : (
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-aura-hover" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} aria-valuetext={text}>
          <div className={`absolute inset-y-0 left-0 rounded-full ${state === 'exceeded' ? 'bg-red-500' : state === 'warning' ? 'bg-amber-400' : 'bg-[linear-gradient(90deg,#ff4fa3,#8b5cf6)]'}`} style={{ width: `${planPct}%` }} />
          {addonPct > 0 && <div className="absolute inset-y-0 bg-aura-secondary" style={{ left: `${planPct}%`, width: `${addonPct}%` }} />}
          <div className="absolute inset-y-0 w-px bg-aura-text/40" style={{ left: '80%' }} aria-hidden="true" />
        </div>
      )}
      {state !== 'ok' && state !== 'unlimited' && state !== 'unknown' && (
        <p className={'text-sm font-medium text-aura-text'} role="status">{t(state === 'exceeded' ? 'meter.exceeded' : 'meter.warning')}</p>
      )}
    </div>
  )
}
