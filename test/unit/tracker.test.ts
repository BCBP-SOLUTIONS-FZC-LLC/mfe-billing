import { describe, expect, it } from '@rstest/core'
import { trackerState, toPurchaseStatus, type PurchaseStatus, type TrackerInput } from '../../src/shared/domain/purchase'
import { POLL_PLANS, delayFor } from '../../src/shared/domain/pollPlans'
import { startPolling, type PollEnv } from '../../src/shared/lib/polling'

const base: TrackerInput = { status: 'pending_payment', inForce: false, elapsedMs: 0, budgetMs: 120_000, hostedPaymentAvailable: true }

describe('PurchaseTracker state machine (LLD §12.1)', () => {
  it.each<[Partial<TrackerInput>, string]>([
    [{ status: 'pending_payment' }, 'processing'],
    [{ status: 'pending_payment', elapsedMs: 120_000 }, 'still_processing'],
    [{ status: 'confirmed' }, 'paid_activating'],
    [{ status: 'confirmed', elapsedMs: 120_000 }, 'paid_slow'],
    [{ status: 'confirmed', inForce: true }, 'done'],
    [{ status: 'confirmed', inForce: true, elapsedMs: 999_999 }, 'done'],
    [{ status: 'failed' }, 'failed'],
    [{ status: 'expired' }, 'not_completed'],
    [{ status: 'cancelled' }, 'not_completed'],
    [{ status: 'requires_action', clientAction: { type: 'payment_session' } }, 'needs_customer'],
    [{ status: 'requires_action', clientAction: { type: '3ds' }, hostedPaymentAvailable: true }, 'needs_customer'],
    [{ status: 'requires_action', clientAction: { type: '3ds' }, hostedPaymentAvailable: false }, 'unsupported_3ds'],
    [{ status: 'unknown' }, 'processing'],
  ])('%j → %s', (input, want) => expect(trackerState({ ...base, ...input })).toBe(want))

  it('never leaves a paid purchase in a state that could offer to pay again', () => {
    const payable = new Set(['needs_customer', 'processing'])
    for (const elapsedMs of [0, 60_000, 120_000, 1e9]) for (const inForce of [false, true])
      expect(payable.has(trackerState({ ...base, status: 'confirmed', inForce, elapsedMs }))).toBe(false)
  })
  it('reads unknown server statuses as unknown, not as confirmed', () => {
    const s: PurchaseStatus = toPurchaseStatus('refunded_by_alien')
    expect(s).toBe('unknown')
    expect(toPurchaseStatus('confirmed')).toBe('confirmed')
  })
})

describe('poll plans (spec §8.2) are data', () => {
  it('purchase: 2 s for ten ticks, then 5 s, and gives up after 2 minutes', () => {
    const p = POLL_PLANS.purchaseTerminal
    expect(delayFor(p, 0, 0)).toBe(2000)
    expect(delayFor(p, 9, 18_000)).toBe(2000)
    expect(delayFor(p, 10, 20_000)).toBe(5000)
    expect(delayFor(p, 30, 119_999)).toBe(5000)
    expect(delayFor(p, 31, 120_000)).toBeUndefined()
  })
  it('conversion: 5 s for 36 ticks (3 min), then 30 s for as long as the page is open', () => {
    const p = POLL_PLANS.conversionDone
    expect(delayFor(p, 35, 0)).toBe(5000)
    expect(delayFor(p, 36, 0)).toBe(30_000)
    expect(delayFor(p, 500, 10 * 3600_000)).toBe(30_000)
  })
})

function fakeEnv() {
  let now = 0
  let hidden = false
  const timers: { at: number; f: () => void; id: number }[] = []
  let seq = 0
  let visible: (() => void) | undefined
  const env: PollEnv = {
    now: () => now,
    setTimeout: (f, ms) => { const id = ++seq; timers.push({ at: now + ms, f, id }); return id },
    clearTimeout: (h) => { const i = timers.findIndex((t) => t.id === h); if (i >= 0) timers.splice(i, 1) },
    hidden: () => hidden,
    onVisible: (f) => { visible = f; return () => { visible = undefined } },
  }
  const advance = async (ms: number) => {
    const end = now + ms
    for (;;) {
      timers.sort((a, b) => a.at - b.at)
      const next = timers[0]
      if (!next || next.at > end) break
      timers.shift()
      now = next.at
      next.f()
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    }
    now = end
  }
  return { env, advance, setHidden: (h: boolean) => { hidden = h; if (!h) visible?.() } }
}

describe('startPolling', () => {
  it('ticks on schedule until the tick reports done, then stops', async () => {
    const { env, advance } = fakeEnv()
    let calls = 0
    startPolling({ steps: [{ everyMs: 1000 }], budgetMs: 60_000 }, async () => ++calls >= 3, { env })
    await advance(10_000)
    expect(calls).toBe(3)
  })
  it('gives up when the budget is spent', async () => {
    const { env, advance } = fakeEnv()
    let gaveUp = false
    startPolling({ steps: [{ everyMs: 1000 }], budgetMs: 3500 }, async () => false, { env, onGiveUp: () => { gaveUp = true } })
    await advance(10_000)
    expect(gaveUp).toBe(true)
  })
  it('keeps going after a failed read (a failed read is not a result)', async () => {
    const { env, advance } = fakeEnv()
    let calls = 0
    startPolling({ steps: [{ everyMs: 1000 }], budgetMs: 60_000 }, async () => { if (++calls < 3) throw new Error('503'); return true }, { env })
    await advance(10_000)
    expect(calls).toBe(3)
  })
  it('pauses while hidden and ticks right away when visible again', async () => {
    const { env, advance, setHidden } = fakeEnv()
    let calls = 0
    startPolling({ steps: [{ everyMs: 1000 }], budgetMs: 600_000 }, async () => { calls++; return false }, { env })
    setHidden(true)
    await advance(10_000)
    expect(calls).toBe(0)
    setHidden(false)
    await advance(0)
    expect(calls).toBeGreaterThan(0)
  })
  it('stops when told to', async () => {
    const { env, advance } = fakeEnv()
    let calls = 0
    const h = startPolling({ steps: [{ everyMs: 1000 }], budgetMs: 60_000 }, async () => { calls++; return false }, { env })
    await advance(2500)
    h.stop()
    const seen = calls
    await advance(10_000)
    expect(calls).toBe(seen)
  })
})
