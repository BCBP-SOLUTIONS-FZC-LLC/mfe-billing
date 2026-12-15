// The operator adapters' own branches (directory lookup on sparse answers, fresh reads, CSV file names) and the
// providers' lazy SDK client, which only builds the real client on the first call and forwards every verb.
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core'
import { cleanup, render, waitFor } from '@testing-library/react'
import type { ApiClient, RequestOptions } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import { mockApi } from '@bcbp-solutions-fzc-llc/frontend-sdk/testing'
import { createOps, type Ops } from '../../src/operator/infrastructure/api/ops'
import { OperatorProviders } from '../../src/operator/app/providers/OperatorProviders'
import { useOps } from '../../src/operator/presentation/features/ops'
import { newIdempotencyKey } from '../../src/shared/domain/idempotency'
import { startPlatform } from '../fixtures/platform'
import { platformNow } from '../fixtures/platform'
import { TID } from '../fixtures/ops'

afterEach(cleanup)

interface Seen { method: string; template: string; o?: RequestOptions | undefined }
function client(respond: (s: Seen) => { data: unknown; headers?: Headers }) {
  const seen: Seen[] = []
  const make = (method: string) => async (template: string, o?: RequestOptions) => {
    const s = { method, template, o }
    seen.push(s)
    const r = respond(s)
    return { data: r.data, status: 200, headers: r.headers ?? new Headers(), requestId: 'r' }
  }
  return { client: { get: make('GET'), post: make('POST'), put: make('PUT'), patch: make('PATCH'), delete: make('DELETE') } as unknown as ApiClient, seen }
}

describe('directory.find (IAM O-8)', () => {
  const hit = (items: unknown) => createOps(client(() => ({ data: items === undefined ? {} : { items } })).client).directory.find('acme', TID)
  it('answers undefined when the answer has no items, or none with that id', async () => {
    expect(await hit(undefined)).toBeUndefined()
    expect(await hit([])).toBeUndefined()
    expect(await hit([{ id: 'someone-else', name: 'Other' }])).toBeUndefined()
  })
  it('keeps only the string fields of the matching tenant, so a hit with only an id is just {id}', async () => {
    expect(await hit([{ id: TID }])).toEqual({ id: TID })
    expect(await hit([{ id: TID, name: 42, slug: null, plan: '', status: undefined }])).toEqual({ id: TID })
  })
  it('returns name, slug, plan and status when all are strings, and asks IAM for the query and limit', async () => {
    const c = client(() => ({ data: { items: [{ id: 'x', name: 'No' }, { id: TID, name: 'Acme Corp', slug: 'acme', plan: 'pro', status: 'active' }] } }))
    expect(await createOps(c.client).directory.find('acme', TID)).toEqual({ id: TID, name: 'Acme Corp', slug: 'acme', plan: 'pro', status: 'active' })
    expect(c.seen[0]).toMatchObject({ method: 'GET', template: '/v1/operator/tenants', o: { query: { q: 'acme', limit: 20 } } })
  })
})

describe('entitlements.get', () => {
  it('is a shared read by default and an undeduplicated one when asked to be fresh', async () => {
    const c = client(() => ({ data: {} }))
    const ops = createOps(c.client)
    await ops.entitlements.get(TID)
    await ops.entitlements.get(TID, true)
    expect(c.seen[0]!.o).not.toHaveProperty('dedupe')
    expect(c.seen[1]!.o).toMatchObject({ dedupe: false })
    expect(c.seen.every((s) => s.template === '/v1/operator/tenants/:id/entitlements' && (s.o?.params as Record<string, string>).id === TID)).toBe(true)
  })
})

describe('csv', () => {
  const run = (data: unknown, cd?: string) => createOps(client(() => ({ data, headers: new Headers(cd ? { 'content-disposition': cd } : {}) })).client).csv('/v1/operator/usage/reports/trial-usage', { month: '2026-12' })
  it('returns the text with no file name when the server sent no Content-Disposition', async () => {
    const r = await run('a,b\n1,2')
    expect(r).toEqual({ text: 'a,b\n1,2' })
    expect('filename' in r).toBe(false)
  })
  it('takes the file name from Content-Disposition, quoted or not', async () => {
    expect((await run('x', 'attachment; filename="trial-usage-2026-12.csv"')).filename).toBe('trial-usage-2026-12.csv')
    expect((await run('x', 'attachment; filename=report.csv')).filename).toBe('report.csv')
  })
  it('a Content-Disposition without a file name gives none, and a body that is not text is stringified', async () => {
    expect('filename' in (await run('x', 'attachment'))).toBe(false)
    expect((await run({ a: 1 })).text).toBe('[object Object]')
  })
  it('asks for text/csv with the month in the query', async () => {
    const c = client(() => ({ data: '' }))
    await createOps(c.client).csv('/v1/operator/billing/reports/trial-addons', { month: '2026-11' })
    expect(c.seen[0]).toMatchObject({ method: 'GET', template: '/v1/operator/billing/reports/trial-addons', o: { query: { month: '2026-11' }, headers: { Accept: 'text/csv' } } })
  })
})

describe('OperatorProviders: the lazy SDK client', () => {
  beforeEach(() => { startPlatform() })
  async function realOps(): Promise<Ops> {
    const { Wrapper } = platformNow()
    let ops: Ops | undefined
    const Grab = () => { ops = useOps(); return null }
    render(<Wrapper><OperatorProviders><Grab /></OperatorProviders></Wrapper>)
    await waitFor(() => expect(ops).toBeDefined())
    return ops as Ops
  }
  it('forwards get, post, put, patch and delete to the SDK client with their verbs, paths, bodies and bodies', async () => {
    const seen: { method: string; path: string; body: string }[] = []
    const answer = (req: Request) => {
      void req.clone().text().then((body) => seen.push({ method: req.method, path: new URL(req.url).pathname, body }))
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const ops = await realOps() // the platform is started; routes are mocked after it
    mockApi({
      'GET /v1/operator/usage/sync-drift': answer,
      'POST /v1/operator/billing/plan-prices': answer,
      'PUT /v1/operator/tenants/:id/collection-pause': answer,
      'PATCH /v1/operator/tenants/:id/quota-addon-shortfalls/:sf': answer,
      'DELETE /v1/operator/tenants/:id/entitlements/overrides/:key': answer,
    })
    const k = newIdempotencyKey()
    await ops.usage.drift()
    await ops.billing.addPrice({ plan: 'pro' } as never, k)
    await ops.billing.collectionPause(TID, { paused: true, reason: 'r' } as never, k)
    await ops.entitlements.resolveShortfall(TID, 'sf-1', 4, { status: 'under_review' } as never, k)
    await ops.entitlements.removeOverride(TID, 'tender_limit', 'because', k)
    await waitFor(() => expect(seen).toHaveLength(5))
    const by = (m: string) => seen.find((s) => s.method === m)!
    expect(by('GET').path).toMatch(/\/v1\/operator\/usage\/sync-drift$/)
    expect(JSON.parse(by('POST').body)).toEqual({ plan: 'pro' })
    expect(by('PUT').path).toContain(`/tenants/${TID}/collection-pause`)
    expect(JSON.parse(by('PUT').body)).toEqual({ paused: true, reason: 'r' })
    expect(by('PATCH').path).toContain('/quota-addon-shortfalls/sf-1')
    expect(by('DELETE').path).toContain('/entitlements/overrides/tender_limit')
    expect(JSON.parse(by('DELETE').body)).toEqual({ reason: 'because' })
  })
})
