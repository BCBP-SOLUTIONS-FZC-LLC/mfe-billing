// Branches of the small shared modules: problem reading, error keys, polling, money, hosted redirect.
import { afterEach, describe, expect, it, rs } from '@rstest/core'
import { AbortedError, NetworkError, ProblemError, TimeoutError } from '@bcbp-solutions-fzc-llc/frontend-sdk/problem'
import { toAppError } from '../../src/shared/infrastructure/api/problem'
import { errorMessage, pickKey } from '../../src/shared/lib/errorMessage'
import { startPolling, type PollEnv } from '../../src/shared/lib/polling'
import { formatMoney, minorDigits, money } from '../../src/shared/domain/money'
import { hostedAllowList, redirectToProvider, toHostedUrl } from '../../src/shared/lib/hostedRedirect'
import type { AppError } from '../../src/shared/domain/errors'

afterEach(() => rs.restoreAllMocks())
const problem = (o: Record<string, unknown>) => new ProblemError({ type: 't', title: 'x', status: 400, ...o } as never)
const err = (o: Partial<AppError>): AppError => ({ code: 'X', status: 400, fields: [], ext: {}, source: 'billing', ...o })

describe('toAppError', () => {
  it('maps the SDK transport errors and anything else', () => {
    expect(toAppError(new AbortedError(), 'billing')).toMatchObject({ code: 'ABORTED', status: 0, source: 'billing' })
    expect(toAppError(new TimeoutError(), 'billing').code).toBe('REQUEST_TIMEOUT')
    expect(toAppError(new NetworkError(), 'billing').code).toBe('NETWORK_ERROR')
    expect(toAppError(new Error('boom'))).toMatchObject({ code: 'UNKNOWN', status: 0, source: 'unknown' })
    expect(toAppError('nope').code).toBe('UNKNOWN')
  })
  it('reads the code from errorCode, then extensions.code, then extensions.error, else from the status', () => {
    expect(toAppError(problem({ errorCode: 'preview_stale', status: 409 })).code).toBe('PREVIEW_STALE')
    expect(toAppError(problem({ status: 409, extensions: { code: 'PREVIEW_EXPIRED' } })).code).toBe('PREVIEW_EXPIRED')
    expect(toAppError(problem({ status: 403, extensions: { error: 'INSUFFICIENT_PERMISSION' } })).code).toBe('FORBIDDEN')
    expect(toAppError(problem({ status: 500 })).status).toBe(500)
    expect(toAppError(problem({ status: 500, errorCode: '' })).code).toBeTruthy()
  })
  it('carries the trace id and retry-after only when present and typed right', () => {
    const a = toAppError(problem({ status: 429, traceId: 'tr1', extensions: { retryAfterSeconds: 30 } }))
    expect(a).toMatchObject({ traceId: 'tr1', retryAfterSeconds: 30 })
    const b = toAppError(problem({ status: 429, extensions: { retryAfterSeconds: '30' } }))
    expect(b).not.toHaveProperty('retryAfterSeconds')
    expect(b).not.toHaveProperty('traceId')
  })
  it('field errors: from validationErrors or extensions.errors; entries missing a field or message are dropped; a code is kept', () => {
    const a = toAppError(problem({ status: 422, validationErrors: [{ field: 'seats', message: 'too low', code: 'min' }, { field: 'x' }, { message: 'y' }, { field: 'plan', message: 'bad' }] }))
    expect(a.fields).toEqual([{ field: 'seats', message: 'too low', code: 'min' }, { field: 'plan', message: 'bad' }])
    expect(toAppError(problem({ status: 422, extensions: { errors: [{ field: 'a', message: 'b' }] } })).fields).toEqual([{ field: 'a', message: 'b' }])
    expect(toAppError(problem({ status: 422, extensions: { errors: 'not a list' } })).fields).toEqual([])
  })
})

describe('errorMessage / pickKey', () => {
  it('without a context the only candidate is errors.<CODE>; string and number ext values become params, others are dropped', () => {
    const r = errorMessage(err({ code: 'SEATS_BELOW_IN_USE', ext: { seats_in_use: 44, who: 'x', nested: { a: 1 }, flag: true } }))
    expect(r.key).toBe('errors.SEATS_BELOW_IN_USE')
    expect(r.params).toMatchObject({ seats_in_use: 44, who: 'x', candidates: 'errors.SEATS_BELOW_IN_USE' })
    expect(r.params).not.toHaveProperty('nested')
    expect(r.params).not.toHaveProperty('flag')
  })
  it('a context adds a specific key first; an ineligible add-on adds the reason key before that', () => {
    expect(errorMessage(err({ code: 'DB_UNAVAILABLE' }), 'seats').key).toBe('errors.DB_UNAVAILABLE.seats')
    const r = errorMessage(err({ code: 'ADDON_NOT_ELIGIBLE', ext: { ineligible_reason: 'owner_only' } }), 'addons')
    expect(r.params.candidates).toBe('errors.ADDON_NOT_ELIGIBLE.owner_only|errors.ADDON_NOT_ELIGIBLE.addons|errors.ADDON_NOT_ELIGIBLE')
    expect(errorMessage(err({ code: 'ADDON_NOT_ELIGIBLE', ext: { ineligible_reason: 5 } }), 'addons').params.candidates).toBe('errors.ADDON_NOT_ELIGIBLE.addons|errors.ADDON_NOT_ELIGIBLE')
    expect(errorMessage(err({ code: 'ADDON_NOT_ELIGIBLE', ext: { ineligible_reason: 'owner_only' } })).params.candidates).toBe('errors.ADDON_NOT_ELIGIBLE')
  })
  it('pickKey takes the first key the catalogue has, else "unavailable" for 5xx/network and "unknown" for the rest', () => {
    const only = (k: string) => (x: string) => x === k
    expect(pickKey(err({ code: 'A' }), only('errors.A'), 'ctx').key).toBe('errors.A')
    expect(pickKey(err({ code: 'A' }), only('errors.A.ctx'), 'ctx').key).toBe('errors.A.ctx')
    expect(pickKey(err({ code: 'A', status: 503 }), () => false).key).toBe('errors.UNAVAILABLE')
    expect(pickKey(err({ code: 'A', status: 0 }), () => false).key).toBe('errors.UNAVAILABLE')
    expect(pickKey(err({ code: 'A', status: 409 }), () => false).key).toBe('errors.UNKNOWN')
    expect(pickKey(err({ code: 'A', ext: { n: 3 } }), () => true).params).toEqual({ n: 3 })
  })
})

function fakeEnv(o: { hidden?: boolean } = {}) {
  let t = 0
  const timers: { f: () => void; at: number; id: number }[] = []
  let id = 0
  let visible: (() => void) | undefined
  let hidden = o.hidden ?? false
  const env: PollEnv = {
    now: () => t,
    setTimeout: (f, ms) => { const x = { f, at: t + ms, id: ++id }; timers.push(x); return x.id },
    clearTimeout: (h) => { const i = timers.findIndex((x) => x.id === h); if (i >= 0) timers.splice(i, 1) },
    hidden: () => hidden,
    onVisible: (f) => { visible = f; return () => { visible = undefined } },
  }
  const advance = async (ms: number) => { t += ms; for (const x of [...timers].filter((y) => y.at <= t)) { timers.splice(timers.indexOf(x), 1); x.f(); await Promise.resolve(); await Promise.resolve() } }
  return { env, advance, timers, setHidden: (h: boolean) => { hidden = h }, show: () => visible?.(), hasVisible: () => visible !== undefined }
}
const plan = { steps: [{ everyMs: 1000 }], budgetMs: 3500 }

describe('startPolling', () => {
  it('ticks on schedule until the tick says done, then stops', async () => {
    const f = fakeEnv(); let n = 0
    startPolling(plan, async () => ++n === 2, { env: f.env })
    await f.advance(1000); await f.advance(1000); await f.advance(5000)
    expect(n).toBe(2)
  })
  it('a throwing tick is not a result: it keeps going until the budget is spent, then gives up once', async () => {
    const f = fakeEnv(); let n = 0; let gaveUp = 0
    startPolling(plan, async () => { n++; throw new Error('x') }, { env: f.env, onGiveUp: () => { gaveUp++ } })
    for (let i = 0; i < 6; i++) await f.advance(1000)
    expect(n).toBeGreaterThanOrEqual(3)
    expect(gaveUp).toBe(1)
  })
  it('gives up without an onGiveUp handler too', async () => {
    const f = fakeEnv()
    startPolling({ steps: [{ everyMs: 1000 }], budgetMs: 0 }, async () => false, { env: f.env })
    expect(f.timers).toHaveLength(0)
  })
  it('does not tick while hidden; becoming visible ticks at once and cancels the pending timer', async () => {
    const f = fakeEnv({ hidden: true }); let n = 0
    startPolling(plan, async () => { n++; return false }, { env: f.env })
    await f.advance(1000)
    expect(n).toBe(0)
    f.setHidden(false); f.show(); await Promise.resolve(); await Promise.resolve()
    expect(n).toBe(1)
  })
  it('stop() cancels the timer and the visibility listener; a stopped poller ignores late events', async () => {
    const f = fakeEnv(); let n = 0
    const h = startPolling(plan, async () => { n++; return false }, { env: f.env })
    expect(f.hasVisible()).toBe(true)
    h.stop()
    expect(f.hasVisible()).toBe(false)
    await f.advance(5000)
    expect(n).toBe(0)
    f.show()
    expect(n).toBe(0)
  })
  it('a visibility event after completion does nothing', async () => {
    const f = fakeEnv(); let n = 0
    startPolling(plan, async () => { n++; return true }, { env: f.env })
    await f.advance(1000)
    const saw = f.hasVisible()
    expect(n).toBe(1)
    if (saw) f.show()
    expect(n).toBe(1)
  })
  it('the browser environment is the default: schedules on real timers and stops cleanly', async () => {
    rs.useFakeTimers()
    try {
      let n = 0
      const h = startPolling({ steps: [{ everyMs: 100 }], budgetMs: 10_000 }, async () => { n++; return n >= 2 })
      await rs.advanceTimersByTimeAsync(250)
      expect(n).toBe(2)
      h.stop()
      const g = startPolling({ steps: [{ everyMs: 100 }], budgetMs: 10_000 }, async () => false)
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      document.dispatchEvent(new Event('visibilitychange'))
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
      document.dispatchEvent(new Event('visibilitychange'))
      g.stop()
    } finally { rs.useRealTimers() }
  })
})

describe('money', () => {
  it('knows the common currencies and asks Intl for the rest (zero-decimal and three-decimal ones included)', () => {
    expect(minorDigits('USD')).toBe(2)
    expect(minorDigits('JPY')).toBe(0)
    expect(minorDigits('CLP')).toBe(0)
    expect(minorDigits('OMR')).toBe(3)
    expect(minorDigits('CHF')).toBe(2)
  })
  it('formats by locale and defaults to English', () => {
    expect(formatMoney(money(2300, 'USD'))).toBe('$23.00')
    expect(formatMoney(money(2300, 'USD'), 'de')).toMatch(/23,00/)
    expect(formatMoney(money(500, 'JPY'))).toBe('¥500')
    expect(formatMoney(money(1500, 'KWD'))).toMatch(/1\.500/)
  })
  it('rejects a currency that is not three capital letters', () => {
    expect(() => money(1, 'usd')).toThrow(TypeError)
    expect(() => money(1, 'US')).toThrow(TypeError)
  })
})

describe('hosted redirect', () => {
  it('the allow-list comes from the flag when it is a list of strings, else the default', () => {
    expect(hostedAllowList({ 'billing.hostedAllowList': ['pay.example.test'] })).toEqual(['pay.example.test'])
    for (const bad of [undefined, {}, { 'billing.hostedAllowList': 'x' }, { 'billing.hostedAllowList': [1] }]) expect(hostedAllowList(bad as never)).toContain('checkout.stripe.com')
  })
  it('redirectToProvider hands the URL to the injected assign, and to window.location.assign by default', () => {
    const url = toHostedUrl('https://checkout.stripe.com/c/1')!
    const seen: string[] = []
    redirectToProvider(url, (u) => seen.push(u))
    expect(seen).toEqual(['https://checkout.stripe.com/c/1'])
    const loc = window.location
    const spy = rs.fn()
    Object.defineProperty(window, 'location', { configurable: true, value: { ...loc, assign: spy } })
    try { redirectToProvider(url) } finally { Object.defineProperty(window, 'location', { configurable: true, value: loc }) }
    expect(spy).toHaveBeenCalledWith('https://checkout.stripe.com/c/1')
  })
})

describe('delayFor', () => {
  it('walks the steps, repeats the last one after the timed steps run out, and stops at the budget', async () => {
    const { delayFor } = await import('../../src/shared/domain/pollPlans')
    const p = { steps: [{ everyMs: 100, times: 2 }, { everyMs: 500, times: 1 }], budgetMs: 10_000 }
    expect([0, 1, 2, 3, 4, 9].map((n) => delayFor(p, n, 0))).toEqual([100, 100, 500, 500, 500, 500])
    expect(delayFor(p, 0, 10_000)).toBeUndefined()
    expect(delayFor({ steps: [], budgetMs: 10 }, 0, 0)).toBeUndefined()
  })
})
