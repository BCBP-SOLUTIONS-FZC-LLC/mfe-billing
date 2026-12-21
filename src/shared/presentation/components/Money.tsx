import type { Money as M } from '../../domain/money'
import { useMsg } from '../../lib/i18n'
import { useFormat } from '../format'

/** Renders {amount_minor, currency} in the user's locale. Formatting only (COM-UX-6). */
export function Money({ value }: { value: M | undefined }) {
  const f = useFormat()
  const t = useMsg()
  if (!value) return <span aria-label={t('common.noAmount')}>—</span>
  return <span>{f.money(value)}</span>
}
