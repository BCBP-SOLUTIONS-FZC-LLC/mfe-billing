// What the purchase tracker records (docs/observability/metrics.md): one purchases_total point when a purchase
// settles, and the confirmed-to-in-force time. Same harness as test/integration/purchase-tracker.test.tsx.
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core'
import { act, cleanup } from '@testing-library/react'
import { PurchaseTracker } from '../../../src/tenant/presentation/components/PurchaseTracker'
import { clearResume } from '../../../src/shared/lib/resume'
import { setTelemetry } from '../../../src/shared/application/telemetry'
import { metricsTelemetry } from '../../../src/tenant/infrastructure/telemetry/metrics'
import { bare, inShell, series } from '../../fixtures/metrics'
import { fakeServices, renderWithServices } from '../../fixtures/services'

const settle = async (ms: number) => { await act(async () => { await rs.advanceTimersByTimeAsync(ms) }) }
beforeEach(async () => { await inShell(); setTelemetry(metricsTelemetry()); clearResume(); rs.useFakeTimers() })
afterEach(() => { cleanup(); rs.useRealTimers(); clearResume() })

const seat = (status: string) => ({ id: 'sp1', kind: 'seats', status, seatsAfter: 52 })
const point = (outcome: string, kind = 'seats') => `billing_billing_purchases_total{domain="billing",environment="test",kind="${kind}",outcome="${outcome}",service="billing"}`

describe('purchase metrics', () => {
  it('counts a purchase once as success when it is in force, and times confirmed to in force', async () => {
    let seats = 50
    const f = fakeServices({ 'billing.getSeatPurchase': seat('confirmed'), 'iam.getSeatUsage': () => ({ licensedSeats: seats, activeUsers: 1, pendingInvitations: 0 }) })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(2000)
    expect(series('billing_billing_purchases_total')).toEqual([])
    seats = 52
    await settle(6000)
    await settle(60_000)
    expect(bare(series('billing_billing_purchases_total'))).toEqual([point('success')])
    expect(series('billing_billing_purchases_total')[0]).toMatch(/ 1$/)
    expect(bare(series('billing_billing_purchase_activation_duration_seconds_count'))).toEqual([
      'billing_billing_purchase_activation_duration_seconds_count{domain="billing",environment="test",kind="seats",service="billing"}',
    ])
  })
  it('counts a declined purchase as failure and records no activation time', async () => {
    const f = fakeServices({ 'billing.getSeatPurchase': seat('failed') })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(4000)
    expect(bare(series('billing_billing_purchases_total'))).toEqual([point('failure')])
    expect(series('billing_billing_purchase_activation_duration_seconds_count')).toEqual([])
  })
  it('counts a paid purchase that never gets in force within the wait as error, and never again', async () => {
    const f = fakeServices({ 'billing.getSeatPurchase': seat('confirmed'), 'iam.getSeatUsage': { licensedSeats: 50, activeUsers: 1, pendingInvitations: 0 } })
    renderWithServices(<PurchaseTracker kind="seats" purchaseId="sp1" seatsAfter={52} />, f.services)
    await settle(2000)
    await settle(125_000)
    await settle(120_000)
    expect(bare(series('billing_billing_purchases_total'))).toEqual([point('error')])
    expect(series('billing_billing_purchases_total')[0]).toMatch(/ 1$/)
  })
})
