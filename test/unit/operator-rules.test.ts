import { describe, expect, it } from '@rstest/core'
import { canReverse, isUuid, limitOverrideValid, monthValid, refundCategories, requiresStepUp, safeFilename, validReason } from '../../src/operator/domain/rules'
import { parseCertification } from '../../src/operator/presentation/pages/CertificationsPage'

describe('operator rules', () => {
  it('a reason is 10–1000 characters after trimming (COM-UX-14)', () => {
    expect(validReason('too short')).toBe(false)
    expect(validReason('   123456789   ')).toBe(false)
    expect(validReason('1234567890')).toBe(true)
    expect(validReason('x'.repeat(1000))).toBe(true)
    expect(validReason('x'.repeat(1001))).toBe(false)
  })
  it('money and provider actions need a step-up; routine ones do not', () => {
    for (const a of ['invoice.refund', 'invoice.adjustment', 'conversion.reverse', 'pricebook.price', 'certification.review']) expect(requiresStepUp(a)).toBe(true)
    for (const a of ['usage.limitsync', 'ent.override.set', 'collection.pause']) expect(requiresStepUp(a)).toBe(false)
  })
  it('add-on invoices allow only three refund categories', () => {
    expect(refundCategories('token_addon')).toEqual(['billing_error', 'duplicate_charge', 'fraud'])
    expect(refundCategories('subscription_cycle')).toContain('goodwill')
    expect(refundCategories(undefined)).toContain('other')
  })
  it('a conversion can be reversed only when confirmed and within 7 days', () => {
    const now = Date.parse('2026-12-14T00:00:00Z')
    expect(canReverse({ state: 'confirmed', confirmedAt: '2026-12-08T00:00:00Z' }, now)).toBe(true)
    expect(canReverse({ state: 'confirmed', confirmedAt: '2026-12-06T00:00:00Z' }, now)).toBe(false)
    expect(canReverse({ state: 'pending', confirmedAt: '2026-12-13T00:00:00Z' }, now)).toBe(false)
    expect(canReverse(undefined, now)).toBe(false)
  })
  it('limit overrides: unlimited never for the API rate, otherwise a positive safe integer', () => {
    expect(limitOverrideValid('api_rate_limit_rps', null)).toBe(false)
    expect(limitOverrideValid('tender_limit', null)).toBe(true)
    expect(limitOverrideValid('tender_limit', 0)).toBe(false)
    expect(limitOverrideValid('tender_limit', 1.5)).toBe(false)
    expect(limitOverrideValid('tender_limit', 2 ** 53)).toBe(false)
    expect(limitOverrideValid('tender_limit', 5)).toBe(true)
  })
  it('validates ids, months and file names', () => {
    expect(isUuid('11111111-1111-4111-8111-111111111111')).toBe(true)
    expect(isUuid('../../etc/passwd')).toBe(false)
    expect(monthValid('2026-12')).toBe(true)
    expect(monthValid('2026-13')).toBe(false)
    expect(safeFilename('../../evil name.csv', 'x.csv')).toBe('_.._evil_name.csv')
    expect(safeFilename('../../evil name.csv', 'x.csv')).not.toMatch(/[\\/]/)
    expect(safeFilename(undefined, 'fallback.csv')).toBe('fallback.csv')
    expect(safeFilename('....', 'fallback.csv')).toBe('fallback.csv')
  })
})

describe('certification file', () => {
  const ok = { provider: 'stripe', adapter_version: '1.1.0', suite_version: '3', results: [{ capability: 'c', case: 'x', passed: true }] }
  it('accepts a well-formed record', () => expect(parseCertification(JSON.stringify(ok))).toMatchObject({ provider: 'stripe' }))
  it.each([
    ['not json', '{nope', 'op.cert.notJson'],
    ['a string', '"x"', 'op.cert.notJson'],
    ['missing provider', JSON.stringify({ ...ok, provider: '' }), 'op.cert.badShape'],
    ['results not an array', JSON.stringify({ ...ok, results: 'x' }), 'op.cert.badShape'],
    ['too big', 'x'.repeat(1024 * 1024 + 1), 'op.cert.tooBig'],
  ])('rejects %s', (_n, text, key) => expect(parseCertification(text)).toBe(key))
})
