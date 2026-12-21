import { useMsg } from '../../lib/i18n'
import { useFormat } from '../format'

export interface StatusChipProps {
  readonly status: string
  readonly trial?: boolean
  readonly autoRenew?: boolean
  readonly endsOn?: string
}
/** Text plus shape, never colour alone. "Ends on {date}" for active with auto-renew off. */
export function StatusChip({ status, trial, autoRenew = true, endsOn }: StatusChipProps) {
  const t = useMsg()
  const f = useFormat()
  let key = `status.${status}`
  let cls = 'badge-neutral'
  if (status === 'none' && trial) key = 'status.trial'
  if (status === 'active') cls = 'badge-success'
  if (status === 'past_due') cls = 'badge-warning'
  if (status === 'cancelled' || status === 'ended') cls = 'badge-error'
  let text = t(key)
  if (text === key) text = t('status.unknown')
  if (status === 'active' && !autoRenew && endsOn) text = t('status.endsOn', { date: f.date(endsOn) })
  return <span className={`badge ${cls}`} data-testid="status-chip">{text}</span>
}
