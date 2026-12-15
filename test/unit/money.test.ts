import { describe, expect, it } from '@rstest/core'
import { formatMoney, fromWire, money, parseMajor } from '../../src/shared/domain/money'

describe('Money', () => {
  it('rejects floats and bad currency codes', () => {
    expect(() => money(10.5, 'USD')).toThrow(TypeError)
    expect(() => money(10, 'usd')).toThrow(TypeError)
    expect(() => money(10, 'US')).toThrow(TypeError)
  })
  it('formats minor units by the currency digits (formatting only)', () => {
    expect(formatMoney(money(39800, 'USD'), 'en')).toBe('$398.00')
    expect(formatMoney(money(500, 'JPY'), 'en')).toContain('500')
    expect(formatMoney(money(1234, 'KWD'), 'en')).toContain('1.234')
  })
  it('reads wire money defensively', () => {
    expect(fromWire(undefined)).toBeUndefined()
    expect(fromWire({ amount_minor: 1.5, currency: 'USD' })).toBeUndefined()
    expect(fromWire({ amount_minor: 100, currency: 'USD' })).toEqual({ amountMinor: 100, currency: 'USD' })
  })
  it('parses typed amounts with integer string handling only', () => {
    expect(parseMajor('398', 'USD')).toBe(39800)
    expect(parseMajor('398.5', 'USD')).toBe(39850)
    expect(parseMajor('0.01', 'USD')).toBe(1)
    expect(parseMajor('398.505', 'USD')).toBeUndefined() // more decimals than the currency has
    expect(parseMajor('0', 'USD')).toBeUndefined()
    expect(parseMajor('-5', 'USD')).toBeUndefined()
    expect(parseMajor('1e3', 'USD')).toBeUndefined()
    expect(parseMajor('1.5', 'JPY')).toBeUndefined()
    expect(parseMajor('0.1', 'USD')).toBe(10) // no 0.1 * 100 float surprise
    // Operator-typed, possibly half-filled currency: "not valid yet", never an exception.
    for (const c of ['', 'U', 'US', 'USDX', '12', 'U$D', ' ']) expect(parseMajor('10', c)).toBeUndefined()
    expect(parseMajor('10', 'usd')).toBe(1000)
    expect(parseMajor('1.15', 'USD')).toBe(115)
  })
})
