import { describe, expect, it } from '@rstest/core'
import { meterState } from '../../src/shared/domain/meter'

describe('meterState (shared)', () => {
  it('null is unlimited, whatever the usage', () => { expect(meterState(0, null)).toBe('unlimited'); expect(meterState(9e12, null)).toBe('unlimited') })
  it('a zero or negative limit: nothing used is ok, anything used is exceeded', () => {
    expect(meterState(0, 0)).toBe('ok')
    expect(meterState(1, 0)).toBe('exceeded')
    expect(meterState(0, -5)).toBe('ok')
    expect(meterState(3, -5)).toBe('exceeded')
  })
  it('ok below 80%, warning from 80% up to the limit, exceeded at and past it', () => {
    expect(meterState(0, 100)).toBe('ok')
    expect(meterState(79, 100)).toBe('ok')
    expect(meterState(80, 100)).toBe('warning')
    expect(meterState(99, 100)).toBe('warning')
    expect(meterState(100, 100)).toBe('exceeded')
    expect(meterState(250, 100)).toBe('exceeded')
  })
})
