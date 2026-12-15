// Money is integer minor units plus an ISO 4217 code (spec §2.6). The only arithmetic anywhere is the
// division for display; amounts shown are Billing's.
export interface Money {
  readonly amountMinor: number
  readonly currency: string
}

export function money(amountMinor: number, currency: string): Money {
  if (!Number.isInteger(amountMinor)) throw new TypeError(`Money needs integer minor units, got ${amountMinor}`)
  if (!/^[A-Z]{3}$/.test(currency)) throw new TypeError(`Money needs an ISO 4217 code, got ${currency}`)
  return { amountMinor, currency }
}

const MINOR_DIGITS: Readonly<Record<string, number>> = { USD: 2, AED: 2, EUR: 2, GBP: 2, JPY: 0, KWD: 3, BHD: 3 }

export function minorDigits(currency: string): number {
  return MINOR_DIGITS[currency] ?? new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
}

/** Formatting only: dividing by 10^minorDigits is not "maths". */
export function formatMoney(m: Money, locale = 'en'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: m.currency }).format(m.amountMinor / 10 ** minorDigits(m.currency))
}

/**
 * Parses an operator-typed amount like "398" or "398.50" into minor units with string handling only
 * (no floating point), refusing more decimals than the currency has. Undefined when invalid or not > 0.
 */
export function parseMajor(input: string, currency: string): number | undefined {
  // Typed by an operator, possibly half-filled: an unusable currency is "not valid yet", never an exception.
  if (!/^[A-Za-z]{3}$/.test(currency)) return undefined
  const digits = minorDigits(currency)
  const m = /^(\d{1,12})(?:\.(\d+))?$/.exec(input.trim())
  if (!m) return undefined
  const frac = m[2] ?? ''
  if (frac.length > digits) return undefined
  const minor = Number(`${m[1]}${frac.padEnd(digits, '0')}`)
  return Number.isSafeInteger(minor) && minor > 0 ? minor : undefined
}

/** Wire money ({amount_minor, currency}) to Money; undefined when absent or malformed. */
export const fromWire = (m: { amount_minor?: number; currency?: string } | undefined): Money | undefined =>
  m && Number.isInteger(m.amount_minor) && m.currency && /^[A-Z]{3}$/.test(m.currency) ? money(m.amount_minor as number, m.currency) : undefined
