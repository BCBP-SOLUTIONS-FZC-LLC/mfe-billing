// Adapter branches: every shape the wire can take for plan change, purchases, reductions, reactivation and the packs switch.
import { describe, expect, it } from '@rstest/core'
import type { ApiClient, RequestOptions } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import { ProblemError } from '@bcbp-solutions-fzc-llc/frontend-sdk/problem'
import { createServices } from '../../src/tenant/infrastructure/api/adapters'
import { newIdempotencyKey } from '../../src/shared/domain/idempotency'

interface Call { method: string; template: string; o?: RequestOptions }
function rig(respond: (c: Call) => unknown) {
  const calls: Call[] = []
  const make = (method: string) => async (template: string, o?: RequestOptions) => {
    const c: Call = { method, template, ...(o ? { o } : {}) }
    calls.push(c)
    const data = respond(c)
    if (data instanceof Error) throw data
    return { data, status: 200, headers: new Headers(), requestId: 'r' }
  }
  const client = { get: make('GET'), post: make('POST'), put: make('PUT'), patch: make('PATCH'), delete: make('DELETE') } as unknown as ApiClient
  return { b: createServices({ client, tenantId: () => 'tid' }).billing, calls }
}
const key = newIdempotencyKey()
const body = (c: Call | undefined) => (c?.o as { body?: unknown } | undefined)?.body

describe('changePlan: every outcome the server can report', () => {
  it.each([
    [{ status: 'applied' }, { kind: 'applied' }],
    [{}, { kind: 'applied' }],
    [{ status: 'scheduled', effective_at: '2027-01-01T00:00:00Z' }, { kind: 'scheduled', effectiveAt: '2027-01-01T00:00:00Z' }],
    [{ status: 'scheduled' }, { kind: 'scheduled' }],
    [{ status: 'pending_payment' }, { kind: 'pending_payment' }],
    [{ status: 'requires_action', client_action: { type: '3ds', client_secret: 's' } }, { kind: 'requires_action', clientAction: { type: '3ds' } }],
    [{ status: 'requires_action' }, { kind: 'requires_action' }],
  ])('%j → %j', async (wire, want) => {
    const { b } = rig(() => wire)
    expect(await b.changePlan({ target: 'pro', recordVersion: 1 }, key)).toEqual(want)
  })
  it('sends the preview id only when there is one', async () => {
    const a = rig(() => ({})); await a.b.changePlan({ target: 'pro', recordVersion: 4, previewId: 'pv' }, key)
    expect(body(a.calls[0])).toEqual({ target_plan: 'pro', record_version: 4, preview_id: 'pv' })
    const c = rig(() => ({})); await c.b.changePlan({ target: 'pro', recordVersion: 4 }, key)
    expect(body(c.calls[0])).toEqual({ target_plan: 'pro', record_version: 4 })
  })
})

describe('purchases', () => {
  it.each([['confirmed', 'confirmed'], ['requires_action', 'requires_action'], ['pending_payment', 'pending'], ['unknown_status', 'pending']])('a %s seat purchase is %s', async (status, kind) => {
    const { b } = rig(() => ({ purchase_id: 'p', status, seats_after: 52 }))
    expect((await b.buySeats({ add: 2, previewId: 'pv' }, key)).kind).toBe(kind)
  })
  it('an add-on purchase takes its kind from the wire, defaulting to add-on', async () => {
    const { b } = rig(() => ({ purchase_id: 'a', status: 'confirmed' }))
    expect((await b.buyAddon({ packCode: 'p', quantity: 2 }, key)).purchase.kind).toBe('addon')
  })
})

describe('reductions, cancel and reactivate', () => {
  it('scheduleReduction keeps what the server sent and "unknown in use" as null', async () => {
    expect(await rig(() => ({ schedule_id: 's', target_seats: 3, effective_at: '2027-01-01T00:00:00Z', seats_in_use: 4 })).b.scheduleReduction(3, key)).toEqual({ id: 's', targetSeats: 3, effectiveAt: '2027-01-01T00:00:00Z', seatsInUse: 4 })
    expect(await rig(() => ({})).b.scheduleReduction(3, key)).toEqual({ seatsInUse: null })
  })
  it('cancel sends the comment only when given', async () => {
    const a = rig(() => ({})); await a.b.cancel({ recordVersion: 1, reason: 'other', comment: 'c' }, key)
    expect(body(a.calls[0])).toEqual({ record_version: 1, reason: 'other', comment: 'c' })
    const c = rig(() => ({})); await c.b.cancel({ recordVersion: 1, reason: 'other' }, key)
    expect(body(c.calls[0])).toEqual({ record_version: 1, reason: 'other' })
  })
  it('reactivate sends seats and interval only when given and defaults missing answers to empty strings', async () => {
    const a = rig(() => ({ kind: 'payment', payment_url: 'https://x' }))
    expect(await a.b.reactivate({ seats: 5, interval: 'year' }, key)).toEqual({ kind: 'payment', paymentUrl: 'https://x' })
    expect(body(a.calls[0])).toEqual({ licensed_seats: 5, interval: 'year' })
    const c = rig(() => ({}))
    expect(await c.b.reactivate({}, key)).toEqual({ kind: '', paymentUrl: '' })
    expect(body(c.calls[0])).toEqual({})
  })
})

describe('token packs', () => {
  it('"route not found" means the feature is off; any other failure is rethrown', async () => {
    const off = new ProblemError({ type: 't', title: 'nf', status: 404, errorCode: 'ROUTE_NOT_FOUND' } as never)
    expect(await rig(() => off).b.getTokenPacks()).toEqual({ state: 'off' })
    const other = new ProblemError({ type: 't', title: 'x', status: 500, errorCode: 'INTERNAL' } as never)
    await expect(rig(() => other).b.getTokenPacks()).rejects.toBeTruthy()
    const nf = new ProblemError({ type: 't', title: 'nf', status: 404, errorCode: 'NOT_FOUND' } as never)
    await expect(rig(() => nf).b.getTokenPacks()).rejects.toBeTruthy()
    await expect(rig(() => new Error('plain')).b.getTokenPacks()).rejects.toBeTruthy()
  })
})
