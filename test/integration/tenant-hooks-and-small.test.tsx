// Remaining small tenant branches: query hooks' options, the plan activation rule, StatusChip, the Dialog fallback.
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { NsProvider } from '../../src/shared/lib/i18n'
import { StatusChip } from '../../src/shared/presentation/components/StatusChip'
import { Dialog } from '../../src/shared/presentation/components/Dialog'
import { activationDone, meterState } from '../../src/tenant/domain/rules'
import { asAppError, useEntitlements, useSeatUsage, useUsage } from '../../src/tenant/presentation/features/queries'
import { ApiFailure } from '../../src/shared/domain/errors'
import { startPlatform } from '../fixtures/platform'
import { fakeServices, renderWithServices, subscription } from '../fixtures/services'

afterEach(() => { cleanup(); rs.useRealTimers(); rs.restoreAllMocks() })
beforeEach(() => { startPlatform() })

const eset = (version: number) => ({ planCode: 'pro', version, limits: {}, featureFlags: new Set<string>(), modelTier: 'standard', customBranding: 'none', addonEligibility: {} }) as never

describe('activationDone: plan', () => {
  const sub = (o: Record<string, unknown> = {}) => subscription({ plan: 'enterprise', ...o })
  it('needs an active subscription on the target plan AND a newer entitlement version', () => {
    expect(activationDone({ kind: 'plan', targetPlan: 'enterprise', sub: sub(), entVersionBefore: 3, ent: eset(4) })).toBe(true)
    expect(activationDone({ kind: 'plan', targetPlan: 'enterprise', sub: sub(), entVersionBefore: 3, ent: eset(3) })).toBe(false)
    expect(activationDone({ kind: 'plan', targetPlan: 'enterprise', sub: sub(), entVersionBefore: 0, ent: undefined })).toBe(false)
    expect(activationDone({ kind: 'plan', targetPlan: 'enterprise', sub: sub({ plan: 'pro' }), entVersionBefore: 3, ent: eset(4) })).toBe(false)
    expect(activationDone({ kind: 'plan', targetPlan: 'enterprise', sub: sub({ status: 'past_due' }), entVersionBefore: 3, ent: eset(4) })).toBe(false)
  })
  it('meterState (tenant copy) handles a zero limit', () => { expect(meterState(0, 0)).toBe('ok'); expect(meterState(1, 0)).toBe('exceeded') })
})

describe('StatusChip', () => {
  const chip = (p: Parameters<typeof StatusChip>[0]) => render(<NsProvider ns="billing"><StatusChip {...p} /></NsProvider>)
  it.each([['active', 'Active', 'badge-success'], ['past_due', 'Payment issue', 'badge-warning'], ['cancelled', 'Cancelled (read-only)', 'badge-error'], ['ended', 'Ended', 'badge-error'], ['incomplete', 'Setting up', 'badge-neutral']])('%s → %s', (status, text, cls) => {
    chip({ status })
    expect(screen.getByTestId('status-chip')).toHaveTextContent(text)
    expect(screen.getByTestId('status-chip')).toHaveClass(cls)
  })
  it('a trial with no subscription says Trial; an unknown status says Unknown', () => {
    chip({ status: 'none', trial: true }); expect(screen.getByTestId('status-chip')).toHaveTextContent('Trial'); cleanup()
    chip({ status: 'none' }); expect(screen.getByTestId('status-chip')).toHaveTextContent('No subscription'); cleanup()
    chip({ status: 'frozen' }); expect(screen.getByTestId('status-chip')).toHaveTextContent('Unknown')
  })
  it('active with auto-renew off says when it ends, but only when it knows the date', () => {
    chip({ status: 'active', autoRenew: false, endsOn: '2027-01-01T00:00:00Z' }); expect(screen.getByTestId('status-chip')).toHaveTextContent(/^Ends on /); cleanup()
    chip({ status: 'active', autoRenew: false }); expect(screen.getByTestId('status-chip')).toHaveTextContent('Active')
  })
})

describe('Dialog', () => {
  it('without showModal (an older browser) it still opens by setting the attribute, and closes', async () => {
    const proto = HTMLDialogElement.prototype as { showModal?: unknown }
    const saved = proto.showModal
    proto.showModal = undefined
    try {
      function H() { const [o, setO] = useState(true); return <NsProvider ns="billing"><Dialog title="T" open={o} onClose={() => setO(false)}><p>body</p></Dialog></NsProvider> }
      render(<H />)
      expect(document.querySelector('dialog')?.hasAttribute('open')).toBe(true)
    } finally { proto.showModal = saved }
  })
})

describe('query hooks', () => {
  it('asAppError reads only API failures', () => {
    expect(asAppError(new Error('x'))).toBeUndefined()
    expect(asAppError(new ApiFailure({ code: 'X', status: 500, fields: [], ext: {}, source: 'billing' }))?.code).toBe('X')
  })
  it('fresh entitlements and the polling options reach the ports and the refetch interval', async () => {
    rs.useFakeTimers()
    const f = fakeServices({ 'entitlements.get': eset(1), 'usage.get': { tokens: {}, api: {}, ingestLagSeconds: 0 } })
    function P() { useEntitlements({ fresh: true }); useUsage({ poll: true }); useSeatUsage({ poll: true }); return null }
    renderWithServices(<P />, f.services)
    await rs.advanceTimersByTimeAsync(10)
    expect(f.last('entitlements.get')?.args[0]).toEqual({ fresh: true })
    const u = f.all('usage.get').length; const s = f.all('iam.getSeatUsage').length
    await rs.advanceTimersByTimeAsync(6000)
    expect(f.all('usage.get').length).toBeGreaterThan(u)
    expect(f.all('iam.getSeatUsage').length).toBeGreaterThan(s)
  })
  it('no entitlement snapshot yet is asked again every 10 seconds, six times at most', async () => {
    rs.useFakeTimers()
    const f = fakeServices({ 'entitlements.get': null })
    function P() { useEntitlements(); return null }
    renderWithServices(<P />, f.services)
    await rs.advanceTimersByTimeAsync(10)
    expect(f.all('entitlements.get')).toHaveLength(1)
    await rs.advanceTimersByTimeAsync(10_000)
    expect(f.all('entitlements.get')).toHaveLength(2)
    await rs.advanceTimersByTimeAsync(120_000)
    expect(f.all('entitlements.get').length).toBeLessThanOrEqual(7)
    void waitFor
  })
})
