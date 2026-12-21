// Display formatting goes through the platform SDK (shared/presentation/format.ts), in the SDK's locale.
import { describe, expect, it } from '@rstest/core'
import { renderHook } from '@testing-library/react'
import { money } from '../../src/shared/domain/money'
import { useFormat } from '../../src/shared/presentation/format'
import { platformNow, startPlatform } from '../fixtures/platform'

const format = () => renderHook(() => useFormat(), { wrapper: platformNow().Wrapper }).result.current

describe('useFormat (SDK formatDate, formatNumber, formatMoney)', () => {
  it('formats minor units by the currency digits', () => {
    startPlatform()
    const f = format()
    expect(f.money(money(39800, 'USD'))).toBe('$398.00')
    expect(f.money(money(500, 'JPY'))).toBe('¥500')
    expect(f.money(money(1500, 'KWD'))).toMatch(/1\.500/)
  })
  it('formats numbers and dates in the locale; a usage period is read in UTC, not the viewer\'s zone', () => {
    startPlatform()
    const f = format()
    expect(f.number(10_000_000)).toBe('10,000,000')
    expect(f.date('2027-01-15T12:00:00Z')).toBe('1/15/2027')
    expect(f.dateUtc('2027-01-01T00:00:00Z')).toBe('1/1/2027')
    expect(f.dateTime('2027-01-15T14:30:00Z')).toMatch(/2027/)
    expect(f.time('2027-01-15T14:30:00Z')).toMatch(/\d/)
  })
})
