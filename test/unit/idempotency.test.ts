import { describe, expect, it } from '@rstest/core'
import { intentKeys, type IdempotencyKey } from '../../src/shared/domain/idempotency'

describe('intent keys (COM-UX-4)', () => {
  const seq = () => { let n = 0; return () => `k${++n}` as IdempotencyKey }
  it('reuses the key for the same input, across retries', () => {
    const k = intentKeys(seq())
    expect(k.for('a')).toBe('k1')
    expect(k.for('a')).toBe('k1')
  })
  it('makes a new key when the input changes, and when the user starts again', () => {
    const k = intentKeys(seq())
    expect(k.for('a')).toBe('k1')
    expect(k.for('b')).toBe('k2')
    k.reset()
    expect(k.for('b')).toBe('k3')
  })
})
