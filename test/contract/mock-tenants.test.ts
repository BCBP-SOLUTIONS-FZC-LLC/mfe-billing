// The mock's tenant-side seed data (dev/mock-commercial/tenants.mjs): eight tenants that must stay different from each
// other and believable, because a local shell is only useful for checking pages if each tenant shows a different situation.
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core'
import type { ChildProcess } from 'node:child_process'
import { spawnMock } from '../fixtures/mockServer'
import { isHostedUrl } from '../../src/shared/domain/hosted'

let origin = ''
let child: ChildProcess
beforeAll(async () => {
  ;({ origin, child } = await spawnMock())
})
afterAll(() => void child?.kill())

const SLUGS = ['acme', 'globex', 'initech', 'umbrella', 'hooli', 'stark', 'wayne', 'soylent']
const get = async (tenant: string, path: string) => {
  const r = await fetch(`${origin}/api/v1/tenants/${tenant}${path}`)
  return { status: r.status, body: (await r.json()) as Record<string, any> }
}

describe('mock tenants', () => {
  it('serves eight different situations by slug', async () => {
    const subs = await Promise.all(SLUGS.map(async (s) => ({ s, ...(await get(s, '/subscription')).body })))
    expect(new Set(subs.map((x) => x.status))).toEqual(new Set(['active', 'none', 'past_due', 'cancelled']))
    expect(new Set(subs.filter((x) => x.plan).map((x) => x.plan))).toEqual(new Set(['starter', 'pro', 'enterprise']))
    expect(new Set(subs.map((x) => x.licensed_seats ?? -1)).size).toBeGreaterThanOrEqual(7)
  })
  it('answers by id as well as by slug, and an unknown tenant with the ACME data', async () => {
    const byId = (await get('22222222-2222-4222-8222-222222222222', '/subscription')).body
    expect(byId.status).toBe('none')
    expect((await get('no-such-tenant', '/subscription')).body.licensed_seats).toBe(50)
  })
  it('a trial that never bought offers only to start, has no payment methods, invoices or history', async () => {
    for (const s of ['globex', 'hooli']) {
      const sub = (await get(s, '/subscription')).body
      expect(sub.actions_available).toEqual(['start_subscription'])
      expect(sub.trial).toBe(true)
      expect((await get(s, '/payment-methods')).status).toBe(404)
      expect((await get(s, '/invoices')).body.items).toEqual([])
      expect((await get(s, '/subscription/history')).body.items).toEqual([])
    }
  })
  it('past due says since when, and only offers to fix the payment; cancelled offers to reactivate', async () => {
    const pd = (await get('umbrella', '/subscription')).body
    expect(pd.past_due_since).toBeTruthy()
    expect(pd.actions_available).toEqual(['update_payment_method', 'view_invoices', 'edit_billing_contact'])
    const c = (await get('wayne', '/subscription')).body
    expect(c.cancelled_at).toBeTruthy()
    expect(c.actions_available).toEqual(['reactivate', 'view_invoices'])
  })
  it.each(SLUGS)('%s: usage status agrees with its own numbers, and every invoice link is an allowed host', async (s) => {
    const u = (await get(s, '/usage')).body.resources.llm_tokens
    expect(u.status).toBe(u.used >= u.limit ? 'exceeded' : u.used >= u.limit * 0.8 ? 'warning' : 'ok')
    expect(u.remaining).toBe(Math.max(0, u.limit - u.used))
    for (const i of (await get(s, '/invoices')).body.items) expect(isHostedUrl(i.hosted_invoice_url), i.invoice_id).toBe(true)
  })
  it('keeps each tenant’s state separate: buying seats for one does not change another', async () => {
    const before = (await get('soylent', '/seat-usage')).body.licensed_seats
    const prev = await fetch(`${origin}/api/v1/tenants/acme/subscription/seats/preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ add_seats: 2 }) })
    expect(prev.status).toBe(200)
    expect((await get('soylent', '/seat-usage')).body.licensed_seats).toBe(before)
  })
})
