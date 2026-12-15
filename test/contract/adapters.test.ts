import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@rstest/core'
import type { ApiClient, RequestOptions } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import { createServices } from '../../src/tenant/infrastructure/api/adapters'
import { createOps } from '../../src/operator/infrastructure/api/ops'
import { newIdempotencyKey } from '../../src/shared/domain/idempotency'
import { ApiFailure } from '../../src/shared/domain/errors'
import { ProblemError } from '@bcbp-solutions-fzc-llc/frontend-sdk/problem'

interface Call { method: string; template: string; o?: RequestOptions }
function recorder(respond: (c: Call) => unknown = () => ({})) {
  const calls: Call[] = []
  const make = (method: string) => async (template: string, o?: RequestOptions) => {
    const c = { method, template, ...(o ? { o } : {}) }
    calls.push(c)
    const data = respond(c)
    if (data instanceof Error) throw data
    return { data, status: 200, headers: new Headers(), requestId: 'r' }
  }
  const client = { get: make('GET'), post: make('POST'), put: make('PUT'), patch: make('PATCH'), delete: make('DELETE') } as unknown as ApiClient
  return { client, calls }
}
const TID = '11111111-1111-4111-8111-111111111111'
const key = newIdempotencyKey()

async function exerciseTenant(client: ApiClient) {
  const s = createServices({ client, tenantId: () => TID })
  const b = s.billing
  const safe = async (f: () => Promise<unknown>) => { try { await f() } catch { /* shapes of empty answers are not under test here */ } }
  await safe(() => b.getSubscription()); await safe(() => b.startCheckout({ plan: 'pro', interval: 'month', seats: 5 }, key))
  await safe(() => b.previewPlanChange('pro')); await safe(() => b.changePlan({ target: 'pro', recordVersion: 1 }, key)); await safe(() => b.cancelPlanChange(key))
  await safe(() => b.previewSeats(1)); await safe(() => b.buySeats({ add: 1, previewId: 'p' }, key)); await safe(() => b.getSeatPurchase('x')); await safe(() => b.listSeatPurchases())
  await safe(() => b.scheduleReduction(3, key)); await safe(() => b.cancelReduction(key)); await safe(() => b.cancel({ recordVersion: 1, reason: 'other' }, key)); await safe(() => b.resume({ recordVersion: 1 }, key))
  await safe(() => b.reactivate({}, key)); await safe(() => b.listPaymentMethods()); await safe(() => b.createCardSetup(key)); await safe(() => b.listInvoices({}))
  await safe(() => b.getTokenPacks()); await safe(() => b.buyAddon({ packCode: 'p', quantity: 1 }, key)); await safe(() => b.getAddonPurchase('x')); await safe(() => b.listAddonPurchases())
  await safe(() => b.createAddonPaymentSession('x', key)); await safe(() => b.listHistory()); await safe(() => b.getContact()); await safe(() => b.updateContact({ recordVersion: 1 }, key))
  await safe(() => s.entitlements.get()); await safe(() => s.usage.get()); await safe(() => s.iam.getTenant()); await safe(() => s.iam.getSeatUsage())
}

describe('tenant adapters (LLD §5.2, §7.2)', () => {
  it('every call goes to /v1/tenants/:id with the session tenant, and never to operator, internal or webhook routes', async () => {
    const { client, calls } = recorder()
    await exerciseTenant(client)
    expect(calls.length).toBe(29) // 25 Billing routes (B-P18 is not wrapped), ENT-T1, UM-T1, P-1, P-27
    for (const c of calls) {
      expect(c.template, `${c.method} ${c.template}`).toMatch(/^\/v1\/tenants\/:id(\/|$)/)
      expect(c.template).not.toMatch(/operator|internal|webhooks/)
      expect(c.o?.params?.id, `${c.method} ${c.template}`).toBe(TID)
    }
  })
  it('no adapter method accepts a tenant id (a page cannot pick another tenant)', () => {
    const { client } = recorder()
    const s = createServices({ client, tenantId: () => TID })
    for (const svc of Object.values(s)) for (const fn of Object.values(svc) as ((...a: unknown[]) => unknown)[]) expect(fn.length).toBeLessThanOrEqual(2)
  })
  it('sends the Idempotency-Key on every route the spec marks req (B-P2, P4, P7, P10, P14, P16, P20, P23)', async () => {
    const { client, calls } = recorder()
    await exerciseTenant(client)
    const required = [
      ['POST', '/v1/tenants/:id/subscription/checkout'], ['POST', '/v1/tenants/:id/subscription/plan-change'], ['POST', '/v1/tenants/:id/subscription/seats/purchases'],
      ['PUT', '/v1/tenants/:id/subscription/seats/scheduled-reduction'], ['POST', '/v1/tenants/:id/subscription/reactivate'], ['POST', '/v1/tenants/:id/payment-methods/setup-session'],
      ['POST', '/v1/tenants/:id/token-addons/purchases'], ['POST', '/v1/tenants/:id/token-addons/purchases/:purchase_id/payment-session'],
    ]
    for (const [m, t] of required) {
      const c = calls.find((x) => x.method === m && x.template === t)
      expect(c, `${m} ${t}`).toBeDefined()
      expect(c?.o?.idempotencyKey, `${m} ${t}`).toBe(key)
    }
  })
  it('sends the key on EVERY write whose Swagger operation declares an Idempotency-Key header, required or optional (COM-UX-4)', async () => {
    // Driven by the pinned Billing Swagger, so a route added or changed there cannot slip past this test.
    const sw = JSON.parse(readFileSync('contracts/billing/swagger.json', 'utf8')) as { basePath?: string; paths: Record<string, Record<string, { parameters?: { name: string; in: string }[] }>> }
    const norm = (t: string) => t.replace(/:[A-Za-z_]+/g, ':x')
    const expected: string[] = []
    for (const [path, ops] of Object.entries(sw.paths)) {
      if (!path.startsWith('/tenants/')) continue // /internal and /webhooks are never called from a browser; operator writes are covered below
      for (const [method, op] of Object.entries(ops)) {
        if (method === 'get') continue
        if ((op.parameters ?? []).some((p) => p.name === 'Idempotency-Key' && p.in === 'header')) expected.push(`${method.toUpperCase()} ${norm(`/v1${path}`.replace(/\{[^}]+\}/g, ':x'))}`)
      }
    }
    expect(expected.length).toBe(13) // the pinned Swagger declares the header on 13 tenant writes
    const { client, calls } = recorder()
    await exerciseTenant(client)
    for (const e of expected) {
      const [m, t] = e.split(' ') as [string, string]
      const c = calls.find((x) => x.method === m && norm(x.template) === t)
      expect(c, `${e} is not wrapped`).toBeDefined()
      expect(c?.o?.idempotencyKey, `${e} sends no Idempotency-Key`).toBe(key)
    }
  })
  it('a 404 ROUTE_NOT_FOUND on the token packs means "off", not an error', async () => {
    const off = new ProblemError({ type: 't', title: 'nf', status: 404, errorCode: 'ROUTE_NOT_FOUND' } as never)
    const { client } = recorder(() => off)
    expect((await createServices({ client, tenantId: () => TID }).billing.getTokenPacks()).state).toBe('off')
  })
  it('any other failure surfaces as an ApiFailure carrying a canonical AppError', async () => {
    const e = new ProblemError({ type: 't', title: 'x', status: 409, errorCode: 'preview_stale' } as never)
    const { client } = recorder(() => e)
    await expect(createServices({ client, tenantId: () => TID }).billing.getSubscription()).rejects.toBeInstanceOf(ApiFailure)
    await expect(createServices({ client, tenantId: () => TID }).billing.getSubscription()).rejects.toMatchObject({ app: { code: 'PREVIEW_STALE', status: 409 } })
  })
  it('usage 404 TENANT_NOT_METERED is zero usage; entitlements 404 is "not yet"', async () => {
    const nm = new ProblemError({ type: 't', title: 'nm', status: 404, errorCode: 'TENANT_NOT_METERED' } as never)
    const nf = new ProblemError({ type: 't', title: 'nf', status: 404, errorCode: 'NOT_FOUND' } as never)
    const s1 = createServices({ client: recorder(() => nm).client, tenantId: () => TID })
    expect((await s1.usage.get()).tokens.used).toBe(0)
    const s2 = createServices({ client: recorder(() => nf).client, tenantId: () => TID })
    expect(await s2.entitlements.get()).toBeUndefined()
  })
  it('the usage and entitlements reads that gate activation are never served from a shared in-flight request', async () => {
    const { client, calls } = recorder()
    const s = createServices({ client, tenantId: () => TID })
    await s.usage.get().catch(() => undefined)
    await s.entitlements.get({ fresh: true }).catch(() => undefined)
    expect(calls.every((c) => c.o?.dedupe === false)).toBe(true)
  })
})

describe('operator adapters (LLD §5.1)', () => {
  it('every call goes under /v1/operator/ and never to a tenant, internal or webhook route', async () => {
    const { client, calls } = recorder()
    const ops = createOps(client)
    const k = key
    const id = TID
    const safe = async (f: () => Promise<unknown>) => { try { await f() } catch { /* */ } }
    await safe(() => ops.directory.find('acme', id))
    for (const f of [
      () => ops.billing.getSubscription(id), () => ops.billing.conversionStub(id, {}, k), () => ops.billing.reverseConversion(id, {}, k), () => ops.billing.sagaAction(id, 's', {}, k), () => ops.billing.collectionPause(id, {}, k),
      () => ops.billing.replay('stripe', 'e', 'r', k), () => ops.billing.listInvoices(id), () => ops.billing.adjustment(id, {}, k), () => ops.billing.refund(id, {}, k), () => ops.billing.disposition(id, 'i', {}, k),
      () => ops.billing.trialAddonCap(id, {}, k), () => ops.billing.startReconciliation({}, k), () => ops.billing.getReconciliation('r'), () => ops.billing.addPrice({}, k), () => ops.billing.upsertPack({}, k),
      () => ops.billing.submitCertification({}, k), () => ops.billing.revokeCertification('c', 'r', k), () => ops.billing.reviewCertification('c', {}, k),
      () => ops.entitlements.get(id), () => ops.entitlements.listOverrides(id), () => ops.entitlements.overrideHistory(id, 'k'), () => ops.entitlements.setOverride(id, 'k', {} as never, k), () => ops.entitlements.removeOverride(id, 'k', 'r', k),
      () => ops.entitlements.getTrialProfile(id), () => ops.entitlements.assignTrialProfile(id, {} as never, k), () => ops.entitlements.purgeTrial(id, k), () => ops.entitlements.listTrialOverrides(id), () => ops.entitlements.setTrialOverride(id, 'k', {} as never, k), () => ops.entitlements.removeTrialOverride(id, 'k', k),
      () => ops.entitlements.listAddons(id), () => ops.entitlements.grantAddon(id, {} as never, k), () => ops.entitlements.removeAddon(id, 'a', 'r', k), () => ops.entitlements.drawdowns(id), () => ops.entitlements.tenantShortfalls(id), () => ops.entitlements.allShortfalls(), () => ops.entitlements.resolveShortfall(id, 's', 3, {} as never, k), () => ops.entitlements.listPlans(), () => ops.entitlements.refreshPlan('pro', k),
      () => ops.usage.month(id, '2026-12'), () => ops.usage.correction(id, {}, k), () => ops.usage.limitSync(id, 'r', k), () => ops.usage.startRecon({}, k), () => ops.usage.getRecon('r'), () => ops.usage.trialReport(), () => ops.usage.drift(),
      () => ops.csv('/v1/operator/billing/reports/trial-addons', { month: '2026-12' }),
    ]) await safe(f)
    expect(calls.length).toBeGreaterThanOrEqual(45)
    for (const c of calls) {
      expect(c.template, `${c.method} ${c.template}`).toMatch(/^\/v1\/operator\//)
      expect(c.template).not.toMatch(/\/tenants\/:id\/(subscription\/(checkout|seats)|token-addons)|internal|webhooks\/:provider$/)
    }
  })
  it('every operator write carries an Idempotency-Key, and the shortfall PATCH carries If-Match', async () => {
    const { client, calls } = recorder()
    const ops = createOps(client)
    await ops.entitlements.resolveShortfall(TID, 's', 7, {} as never, key).catch(() => undefined)
    await ops.billing.refund(TID, {}, key).catch(() => undefined)
    await ops.entitlements.removeOverride(TID, 'tender_limit', 'reason here ok', key).catch(() => undefined)
    for (const c of calls) {
      expect(c.o?.idempotencyKey).toBe(key)
    }
    expect(calls.find((c) => c.method === 'PATCH')?.o?.headers?.['If-Match']).toBe('7')
  })
})
