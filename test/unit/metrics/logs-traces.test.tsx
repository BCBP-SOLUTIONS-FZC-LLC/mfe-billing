// Logs and traces leave through the platform SDK only (frontend-sdk/logging and /tracing, via the telemetry ports).
// The SDK test platform captures what the collector would receive.
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core'
import { act, cleanup } from '@testing-library/react'
import { PurchaseTracker } from '../../../src/tenant/presentation/components/PurchaseTracker'
import { clearResume } from '../../../src/shared/lib/resume'
import { toHostedUrl } from '../../../src/shared/lib/hostedRedirect'
import { setTelemetry } from '../../../src/shared/application/telemetry'
import { metricsTelemetry as tenant } from '../../../src/tenant/infrastructure/telemetry/metrics'
import { metricsTelemetry as operator } from '../../../src/operator/infrastructure/telemetry/metrics'
import { makeHttp } from '../../../src/shared/infrastructure/api/scope'
import { inShell } from '../../fixtures/metrics'
import { platformNow } from '../../fixtures/platform'
import { fakeServices, renderWithServices } from '../../fixtures/services'

const settle = async (ms: number) => { await act(async () => { await rs.advanceTimersByTimeAsync(ms) }) }
afterEach(() => { cleanup(); rs.useRealTimers(); clearResume() })

describe('logs and traces go through the SDK', () => {
  beforeEach(async () => { await inShell(); setTelemetry(tenant()); clearResume() })

  it('logs a rejected provider URL without the URL', () => {
    expect(toHostedUrl('https://evil.example/pay')).toBeUndefined()
    const rec = platformNow().logs.find((l) => l.body === 'billing provider url rejected')
    expect(rec?.level).toBe('warn')
    expect(rec?.attributes).toMatchObject({ reason: 'not_allow_listed' })
    expect(JSON.stringify(rec)).not.toContain('evil.example')
  })

  it('logs an API fault with bounded facts and no route', async () => {
    const http = makeHttp({ get: async () => { throw new Error('boom') } } as never, 'billing')
    await expect(http.get('/v1/tenants/{tenantId}/subscription')).rejects.toBeTruthy()
    const rec = platformNow().logs.find((l) => l.body === 'billing api call failed')
    expect(rec?.attributes).toMatchObject({ source: 'billing', method: 'GET', status: 0, code: 'UNKNOWN' })
    expect(JSON.stringify(rec?.attributes)).not.toContain('tenantId')
  })

  it('traces a purchase from confirmed to in force', async () => {
    rs.useFakeTimers()
    let seats = 50
    const f = fakeServices({ 'billing.getSeatPurchase': { id: 'sp1', kind: 'seats', status: 'confirmed', seatsAfter: 52 }, 'iam.getSeatUsage': () => ({ licensedSeats: seats, activeUsers: 1, pendingInvitations: 0 }) })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(2000)
    expect(platformNow().spans.filter((s) => s.name === 'billing.purchase.activation')).toEqual([])
    seats = 52
    await settle(6000)
    await settle(60_000)
    const spans = platformNow().spans.filter((s) => s.name === 'billing.purchase.activation')
    expect(spans).toHaveLength(1)
    expect(spans[0]?.attributes).toMatchObject({ kind: 'seats', outcome: 'success' })
  })

  it('logs how a purchase settled', async () => {
    rs.useFakeTimers()
    const f = fakeServices({ 'billing.getSeatPurchase': { id: 'sp1', kind: 'seats', status: 'failed', seatsAfter: 52 } })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(4000)
    expect(platformNow().logs.find((l) => l.body === 'billing purchase settled')?.attributes).toMatchObject({ kind: 'seats', outcome: 'failure', state: 'failed' })
  })
})

describe('the operator write', () => {
  beforeEach(async () => { await inShell(); setTelemetry(operator()) })
  const t = () => operator()
  it('is a span, and its result is logged with the action and the error code', async () => {
    const out = await t().span('billing.operator.write', async () => 7, { action: 'saga.retry' })
    expect(out).toBe(7)
    await expect(t().span('billing.operator.write', async () => { throw new Error('x') }, { action: 'saga.retry' })).rejects.toThrow('x')
    const spans = platformNow().spans.filter((s) => s.name === 'billing.operator.write')
    expect(spans).toHaveLength(2)
    expect(spans[1]?.status).toBe('error')
    expect(spans[0]?.status).not.toBe('error')
    expect(spans[0]?.attributes).toMatchObject({ action: 'saga.retry' })
    t().operatorWriteFinished({ action: 'saga.retry', outcome: 'failure', code: 'CONFLICT' })
    t().operatorWriteFinished({ action: 'saga.retry', outcome: 'success' })
    const logs = platformNow().logs.filter((l) => l.body === 'billing operator write finished')
    expect(logs.map((l) => l.level)).toEqual(['warn', 'info'])
    expect(logs[0]?.attributes).toMatchObject({ action: 'saga.retry', outcome: 'failure', code: 'CONFLICT' })
  })
  it('is a no-op port until wired', async () => {
    const { noTelemetry } = await import('../../../src/shared/application/telemetry')
    expect(await noTelemetry.span('x', () => 3)).toBe(3)
    noTelemetry.startSpan('x').end()
    noTelemetry.log('info', 'x')
  })
})
