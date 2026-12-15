import { formatMoney, type Money as M } from '../../domain/money'
import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../lib/i18n'

/** Renders {amount_minor, currency} in the user's locale. Formatting only (COM-UX-6). */
export function Money({ value }: { value: M | undefined }) {
  const { locale } = useLocale()
  const t = useMsg()
  if (!value) return <span aria-label={t('common.noAmount')}>—</span>
  return <span>{formatMoney(value, locale)}</span>
}
