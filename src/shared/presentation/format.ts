// Display formatting through the platform SDK (frontend-sdk/i18n: formatDate, formatNumber, formatMoney), never
// `Intl` or `toLocale*String` here: the SDK owns the locale, the calendar-day rule and the fallbacks. The hook
// subscribes to the locale, so a locale change re-renders what shows a date, a number or an amount.
// The one thing kept here is the minor-unit division for money (COM-UX-6): amounts are integers plus an ISO
// 4217 code, the SDK formats a major-unit number.
import { formatDate, formatMoney as sdkFormatMoney, formatNumber } from '@bcbp-solutions-fzc-llc/frontend-sdk/i18n'
import { useLocale } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { minorDigits, type Money } from '../domain/money'

type When = Date | number | string

const DATE_TIME: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: 'numeric', second: 'numeric' }

export const money = (m: Money): string => sdkFormatMoney(m.amountMinor / 10 ** minorDigits(m.currency), m.currency)

export interface Formatters {
  /** An instant as a date, in the viewer's time zone. */
  date(d: When): string
  /** An instant as a date in UTC (usage periods start and end at 00:00 UTC). */
  dateUtc(d: When): string
  dateTime(d: When): string
  time(d: When): string
  number(n: number): string
  money(m: Money): string
}

export function useFormat(): Formatters {
  useLocale()
  return {
    date: (d) => formatDate(d),
    dateUtc: (d) => formatDate(d, { timeZone: 'UTC' }),
    dateTime: (d) => formatDate(d, DATE_TIME),
    time: (d) => formatDate(d, TIME),
    number: (n) => formatNumber(n),
    money,
  }
}
