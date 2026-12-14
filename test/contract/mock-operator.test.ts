// The local mock's operator routes (dev/mock-commercial/operator.mjs) must answer every call the operator adapters make:
// a route the mock forgets would show as a broken page in a local shell. This drives each `createOps` method into the
// mock's router directly (no network) and checks it did not fall through to "no operator mock".
import { describe, expect, it } from '@rstest/core'
import type { ApiClient, RequestOptions } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import { ProblemError } from '@bcbp-solutions-fzc-llc/frontend-sdk/problem'
// @ts-expect-error plain .mjs dev module without types
import { operatorRoutes } from '../../dev/mock-commercial/operator.mjs'
import { createOps } from '../../src/operator/infrastructure/api/ops'
import { newIdempotencyKey } from '../../src/shared/domain/idempotency'

const misses: string[] = []
const failures: string[] = []
function client(): ApiClient {
  const call = (method: string) => async (template: string, o?: RequestOptions) => {
    const params = (o?.params ?? {}) as Record<string, string>
    const path = '/api' + template.replace(/:([A-Za-z_]+)/g, (_m, k: string) => encodeURIComponent(params[k] ?? `:${k}`))
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries((o?.query ?? {}) as Record<string, unknown>)) if (v !== undefined) q.set(k, String(v))
    const body = (o as { body?: unknown } | undefined)?.body ?? {}
    const headers = Object.fromEntries(Object.entries(((o as { headers?: Record<string, string> } | undefined)?.headers) ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
    let out: { status: number; payload: unknown } | undefined
    const handled = await operatorRoutes({ method, path, query: q, headers, readBody: async () => body, send: (status: number, payload: unknown) => { out = { status, payload } } })
    if (!handled || !out || out.status === 404 && JSON.stringify(out.payload).includes('no operator mock')) { misses.push(`${method} ${path}`); return { data: {}, status: 404, headers: new Headers(), requestId: 'r' } }
    if (out.status >= 400) { failures.push(`${method} ${path} -> ${out.status}`); throw new ProblemError(out.payload as never) }
    return { data: out.payload, status: out.status, headers: new Headers(), requestId: 'r' }
  }
  return { get: call('GET'), post: call('POST'), put: call('PUT'), patch: call('PATCH'), delete: call('DELETE') } as unknown as ApiClient
}

const TID = '11111111-1111-4111-8111-111111111111'
const k = () => newIdempotencyKey()
const reason = 'mock check'

describe('mock operator routes cover every operator adapter call', () => {
  it('answers each one', async () => {
    const o = createOps(client())
    const b = o.billing; const e = o.entitlements; const u = o.usage
    const calls: Array<() => Promise<unknown>> = [
      () => o.directory.find('acme', TID),
      () => b.getSubscription(TID), () => b.conversionStub(TID, { reason } as never, k()), () => b.reverseConversion(TID, { reason } as never, k()), () => b.sagaAction(TID, 's1', { reason } as never, k()),
      () => b.collectionPause(TID, { reason, paused: true } as never, k()), () => b.replay('stripe', 'evt_1', reason, k()), () => b.listInvoices(TID),
      () => b.adjustment(TID, { reason, kind: 'credit' } as never, k()), () => b.refund(TID, { reason } as never, k()), () => b.disposition(TID, 'in_1003', { reason, disposition: 'void' } as never, k()),
      () => b.trialAddonCap(TID, { reason, max_packs: 1 } as never, k()), () => b.startReconciliation({ reason, provider: 'stripe' } as never, k()),
      () => b.addPrice({ reason } as never, k()), () => b.upsertPack({ reason, pack_code: 'p10' } as never, k()), () => b.submitCertification({ reason, provider: 'stripe' } as never, k()),
      () => b.revokeCertification('cert1', reason, k()), () => b.reviewCertification('cert2', { reason, decision: 'approve' } as never, k()),
      () => e.get(TID), () => e.listOverrides(TID), () => e.setOverride(TID, 'tender_limit', { value: 3, reason } as never, k()), () => e.removeOverride(TID, 'tender_limit', reason, k()),
      () => e.getTrialProfile(TID), () => e.assignTrialProfile(TID, { reason, profile: 'standard' } as never, k()), () => e.listTrialOverrides(TID), () => e.setTrialOverride(TID, 'tender_limit', { value: 1, reason } as never, k()),
      () => e.removeTrialOverride(TID, 'tender_limit', k()), () => e.listAddons(TID), () => e.grantAddon(TID, { reason, limit_key: 'llm_token_quota_monthly', total_tokens: 10 } as never, k()),
      () => e.drawdowns(TID), () => e.tenantShortfalls(TID), () => e.allShortfalls(), () => e.listPlans(), () => e.refreshPlan('pro', k()), () => e.purgeTrial(TID, k()),
      () => u.month(TID, '2026-12'), () => u.correction(TID, { reason, delta: 1, resource: 'llm_tokens' } as never, k()), () => u.limitSync(TID, reason, k()), () => u.startRecon({ reason, month: '2026-11' } as never, k()),
      () => u.trialReport('2026-12'), () => u.drift(),
    ]
    for (const c of calls) await c()
    expect(misses).toEqual([])
    expect(failures).toEqual([])
  })
  it('reads back what it wrote: a granted add-on is listed, a resolved shortfall changes status, a started run is readable', async () => {
    const o = createOps(client())
    const before = ((await o.entitlements.listAddons(TID)) as unknown[]).length
    await o.entitlements.grantAddon(TID, { reason, limit_key: 'llm_token_quota_monthly', total_tokens: 5 } as never, k())
    expect(((await o.entitlements.listAddons(TID)) as unknown[]).length).toBe(before + 1)
    const open = ((await o.entitlements.allShortfalls('open')) as { items?: { id: string; record_version: number }[] }).items ?? []
    expect(open.length).toBeGreaterThan(0)
    const s = open[0]!
    await o.entitlements.resolveShortfall(TID, s.id, s.record_version, { resolution: 'accepted_loss', reason } as never, k())
    expect(((await o.entitlements.allShortfalls('open')) as { items?: { id: string }[] }).items?.some((x) => x.id === s.id)).toBe(false)
    const run = (await o.billing.startReconciliation({ reason, provider: 'stripe', window_start: '2026-11-01T00:00:00Z', window_end: '2026-11-10T00:00:00Z' } as never, k())) as { run_id?: string }
    expect(((await o.billing.getReconciliation(run.run_id!)) as { run_id?: string }).run_id).toBe(run.run_id)
  })
  it('a write with no reason is refused, as the real services do', async () => {
    const o = createOps(client())
    await expect(o.billing.adjustment(TID, { kind: 'credit' } as never, k())).rejects.toMatchObject({ app: { code: 'VALIDATION', status: 422 } })
  })
})
