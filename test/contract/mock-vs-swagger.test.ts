// The local mock against the pinned Swagger files: every browser-facing operation (not /internal/, not webhooks) is
// either answered by the mock or listed below as knowingly unmocked. A new operation in a re-pinned contract fails
// here until someone mocks it or lists it, so the local environment cannot drift silently from the services.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core'
import { spawnMock } from '../fixtures/mockServer'

interface Swagger { basePath?: string; paths: Record<string, Record<string, unknown>> }
const load = (dir: string): Swagger => JSON.parse(readFileSync(join(__dirname, '../../contracts', dir, 'swagger.json'), 'utf8')) as Swagger
const ID = '11111111-1111-4111-8111-111111111111'
const METHODS = ['get', 'post', 'put', 'patch', 'delete']

/** Browser-facing operations: Billing's basePath is /api/v1, the others carry /api/v1 in each path. */
function operations(): { method: string; path: string }[] {
  const out: { method: string; path: string }[] = []
  for (const dir of ['billing', 'entitlements', 'usage-metering']) {
    const sw = load(dir)
    const base = sw.basePath && sw.basePath !== '/' ? sw.basePath : ''
    for (const [p, item] of Object.entries(sw.paths)) {
      const full = `${base}${p}`
      if (/\/internal\/|\/webhooks?\//.test(full)) continue
      for (const m of METHODS) if (item[m]) out.push({ method: m.toUpperCase(), path: full.replace(/\{[^}]+\}/g, ID) })
    }
  }
  return out
}

/** Operations the mock does not serve, on purpose. Keep this short; each line needs a reason. */
const KNOWINGLY_UNMOCKED: string[] = [
  // The operator screens do not read a single override or its history (audit G-8); the list route is mocked.
  'GET /api/v1/operator/tenants/:id/entitlements/overrides/:id',
  'GET /api/v1/operator/tenants/:id/entitlements/overrides/:id/history',
]

let origin = ''
let stop: () => void = () => undefined
beforeAll(async () => {
  const m = await spawnMock()
  origin = m.origin
  stop = () => m.child.kill()
})
afterAll(() => stop())

describe('mock-commercial covers the pinned contracts', () => {
  it('has operations to check', () => {
    expect(operations().length).toBeGreaterThan(60)
  })
  it('answers every browser-facing operation (a "no mock for" or "no operator mock" 404 is a gap)', async () => {
    const gaps: string[] = []
    for (const op of operations()) {
      const res = await fetch(`${origin}${op.path.startsWith('/api') ? op.path : `/api/v1${op.path}`}`, {
        method: op.method,
        headers: { 'content-type': 'application/json', 'idempotency-key': 'k-1', 'if-match': '1' },
        ...(op.method === 'GET' || op.method === 'DELETE' ? {} : { body: '{}' }),
      })
      const text = await res.text()
      if (res.status === 404 && /no (operator )?mock/.test(text)) gaps.push(`${op.method} ${op.path.replaceAll(ID, ':id')}`)
    }
    expect(gaps.sort()).toEqual([...KNOWINGLY_UNMOCKED].sort())
  })
})
