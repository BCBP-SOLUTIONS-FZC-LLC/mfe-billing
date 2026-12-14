import { formatMoney, type Money as M } from '../../domain/money'
import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'

/** Renders {amount_minor, currency} in the user's locale. Formatting only (COM-UX-6). */
export function Money({ value }: { value: M | undefined }) {
  const { locale } = useLocale()
  if (!value) return <span aria-label="no amount">—</span>
  return <span>{formatMoney(value, locale)}</span>
}
