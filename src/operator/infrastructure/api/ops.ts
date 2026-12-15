// Operator adapters (LLD §7.2). Every template starts /v1/operator/ (a test asserts it). Every write
// takes an Idempotency-Key and a reason; Entitlements ignores the key but receives one anyway.
import type { ApiClient } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import { makeHttp, type Http } from '../../../shared/infrastructure/api/scope'
import type { IdempotencyKey } from '../../../shared/domain/idempotency'
import type * as B from '../../../shared/infrastructure/api/generated/billing'
import type * as E from '../../../shared/infrastructure/api/generated/entitlements'
import type * as U from '../../../shared/infrastructure/api/generated/usage'

export const OP = '/v1/operator'
type K = IdempotencyKey

export interface TenantRef { readonly id: string; readonly name?: string; readonly slug?: string; readonly plan?: string; readonly status?: string }

export function createOps(client: ApiClient) {
  const b: Http = makeHttp(client, 'billing')
  const e: Http = makeHttp(client, 'entitlements')
  const u: Http = makeHttp(client, 'usage')
  const iam: Http = makeHttp(client, 'iam')
  const T = `${OP}/tenants/:id`
  const t = (id: string, extra: Record<string, string> = {}) => ({ id, ...extra })

  return {
    directory: {
      /** IAM O-8: resolve a tenant header from ?slug= (match on id). */
      async find(q: string, id: string): Promise<TenantRef | undefined> {
        const r = (await iam.get<{ items?: Record<string, unknown>[] }>(`${OP}/tenants`, { query: { q, limit: 20 } })).data
        const hit = (r.items ?? []).find((x) => x.id === id)
        if (!hit) return undefined
        const s = (k: string) => (typeof hit[k] === 'string' ? (hit[k] as string) : undefined)
        return { id, ...(s('name') ? { name: s('name') as string } : {}), ...(s('slug') ? { slug: s('slug') as string } : {}), ...(s('plan') ? { plan: s('plan') as string } : {}), ...(s('status') ? { status: s('status') as string } : {}) }
      },
    },
    billing: {
      /** B-O7 */ getSubscription: async (id: string) => (await b.get<B.OperatorSubscriptionView>(`${T}/subscription`, { params: t(id) })).data,
      /** B-O1 */ conversionStub: async (id: string, body: B.StubConversionRequest, key: K) => (await b.post<B.StubConversionResult>(`${T}/conversions`, { params: t(id), body: body, key })).data,
      /** B-O8 */ reverseConversion: async (id: string, body: B.ReversalRequest, key: K) => (await b.post<B.ReversalResult>(`${T}/conversion-reversals`, { params: t(id), body: body, key })).data,
      /** B-O9 */ sagaAction: async (id: string, sagaId: string, body: B.SagaActionRequest, key: K) => (await b.post<unknown>(`${T}/conversion-sagas/:saga_id/actions`, { params: t(id, { saga_id: sagaId }), body: body, key })).data,
      /** B-O10 */ collectionPause: async (id: string, body: B.CollectionPauseRequest, key: K) => (await b.put<unknown>(`${T}/collection-pause`, { params: t(id), body: body, key })).data,
      /** B-O13 */ replay: async (provider: string, eventId: string, reason: string, key: K) => (await b.post<unknown>(`${OP}/billing/webhook-events/:provider/:provider_event_id/replay`, { params: { provider, provider_event_id: eventId }, body: { reason }, key })).data,
      /** B-O4 */ listInvoices: async (id: string, cursor?: string) => (await b.get<B.List_app_OperatorInvoiceView>(`${T}/invoices`, { params: t(id), query: { cursor, limit: 50 } })).data,
      /** B-O2 */ adjustment: async (id: string, body: B.AdjustmentRequest, key: K) => (await b.post<B.AdjustmentResult>(`${T}/adjustments`, { params: t(id), body: body, key })).data,
      /** B-O3 */ refund: async (id: string, body: B.RefundRequest, key: K) => (await b.post<B.RefundResult>(`${T}/refunds`, { params: t(id), body: body, key })).data,
      /** B-O16 */ disposition: async (id: string, invoiceId: string, body: B.DispositionRequest, key: K) => (await b.post<B.DispositionResult>(`${T}/invoices/:invoice_id/disposition`, { params: t(id, { invoice_id: invoiceId }), body: body, key })).data,
      /** B-O18 */ trialAddonCap: async (id: string, body: B.TrialAddonCapRequest, key: K) => (await b.put<B.TrialAddonCapView>(`${T}/trial-addon-cap`, { params: t(id), body: body, key })).data,
      /** B-O5 */ startReconciliation: async (body: B.ReconciliationRequest, key: K) => (await b.post<{ run_id?: string }>(`${OP}/billing/reconciliation-runs`, { body: body, key })).data,
      /** B-O6 */ getReconciliation: async (runId: string) => (await b.get<B.ReconciliationRunView>(`${OP}/billing/reconciliation-runs/:run_id`, { params: { run_id: runId }, dedupe: false })).data,
      /** B-O11 */ addPrice: async (body: B.PlanPriceRequest, key: K) => (await b.post<B.PlanPriceView>(`${OP}/billing/plan-prices`, { body: body, key })).data,
      /** B-O12 */ upsertPack: async (body: B.TokenPackRequest, key: K) => (await b.post<unknown>(`${OP}/billing/token-packs`, { body: body, key })).data,
      /** B-O14 */ submitCertification: async (body: B.CertificationRequest, key: K) => (await b.post<B.CertificationView>(`${OP}/billing/provider-certifications`, { body: body, key })).data,
      /** B-O15 */ revokeCertification: async (certId: string, reason: string, key: K) => (await b.post<B.CertificationView>(`${OP}/billing/provider-certifications/:cert_id/revoke`, { params: { cert_id: certId }, body: { reason }, key })).data,
      /** B-O17 */ reviewCertification: async (certId: string, body: B.ReviewRequest, key: K) => (await b.post<B.CertificationView>(`${OP}/billing/provider-certifications/:cert_id/review`, { params: { cert_id: certId }, body: body, key })).data,
    },
    entitlements: {
      get: async (id: string, fresh = false) => (await e.get<E.EffectiveSetResponse>(`${T}/entitlements`, { params: t(id), ...(fresh ? { dedupe: false } : {}) })).data,
      listOverrides: async (id: string) => (await e.get<E.OverrideResponse[]>(`${T}/entitlements/overrides`, { params: t(id) })).data,
      overrideHistory: async (id: string, key: string) => (await e.get<E.OverrideHistoryResponse[]>(`${T}/entitlements/overrides/:limitKey/history`, { params: t(id, { limitKey: key }) })).data,
      setOverride: async (id: string, key: string, body: E.SetOverrideBody, k: K) => (await e.put<E.OverrideResponse>(`${T}/entitlements/overrides/:limitKey`, { params: t(id, { limitKey: key }), body: body, key: k })).data,
      removeOverride: async (id: string, key: string, reason: string, k: K) => (await e.delete<unknown>(`${T}/entitlements/overrides/:limitKey`, { params: t(id, { limitKey: key }), body: { reason }, key: k })).data,
      getTrialProfile: async (id: string) => (await e.get<E.TrialAssignmentResponse>(`${T}/entitlements/trial-profile`, { params: t(id) })).data,
      assignTrialProfile: async (id: string, body: E.AssignTrialProfileBody, k: K) => (await e.put<E.TrialAssignmentResponse>(`${T}/entitlements/trial-profile`, { params: t(id), body: body, key: k })).data,
      purgeTrial: async (id: string, k: K) => (await e.delete<unknown>(`${T}/entitlements/trial-profile`, { params: t(id), key: k })).data,
      listTrialOverrides: async (id: string) => (await e.get<E.TrialOverrideResponse[]>(`${T}/entitlements/trial-overrides`, { params: t(id) })).data,
      setTrialOverride: async (id: string, key: string, body: E.SetTrialOverrideBody, k: K) => (await e.put<E.TrialOverrideResponse>(`${T}/entitlements/trial-overrides/:limitKey`, { params: t(id, { limitKey: key }), body: body, key: k })).data,
      removeTrialOverride: async (id: string, key: string, k: K) => (await e.delete<unknown>(`${T}/entitlements/trial-overrides/:limitKey`, { params: t(id, { limitKey: key }), key: k })).data,
      listAddons: async (id: string) => (await e.get<E.AddonResponse[]>(`${T}/entitlements/addons`, { params: t(id) })).data,
      grantAddon: async (id: string, body: E.AddAddonBody, k: K) => (await e.post<E.AddonResponse>(`${T}/entitlements/addons`, { params: t(id), body: body, key: k })).data,
      removeAddon: async (id: string, addonId: string, reason: string, k: K) => (await e.delete<unknown>(`${T}/entitlements/addons/:addonId`, { params: t(id, { addonId }), body: { reason }, key: k })).data,
      drawdowns: async (id: string) => (await e.get<E.DrawdownResponse[]>(`${T}/entitlements/addons/drawdowns`, { params: t(id) })).data,
      tenantShortfalls: async (id: string, status?: string) => (await e.get<E.ShortfallPageResponse>(`${T}/entitlements/addons/shortfalls`, { params: t(id), query: { status } })).data,
      allShortfalls: async (status?: string, cursor?: string) => (await e.get<E.ShortfallPageResponse>(`${OP}/quota-addon-shortfalls`, { query: { status, cursor, limit: 50 } })).data,
      resolveShortfall: async (id: string, shortfallId: string, recordVersion: number, body: E.ResolveShortfallBody, k: K) => (await e.patch<E.ShortfallResponse>(`${T}/quota-addon-shortfalls/:shortfall_id`, { params: t(id, { shortfall_id: shortfallId }), body: body, headers: { 'If-Match': String(recordVersion) }, key: k })).data,
      listPlans: async () => (await e.get<unknown>(`${OP}/plans`)).data,
      refreshPlan: async (code: string, k: K) => (await e.post<unknown>(`${OP}/plans/:planCode/refresh`, { params: { planCode: code }, body: {}, key: k })).data,
    },
    usage: {
      /** UM-O1 */ month: async (id: string, month?: string) => (await u.get<U.monthBody>(`${T}/usage`, { params: t(id), query: { month }, dedupe: false })).data,
      /** UM-O4 */ correction: async (id: string, body: U.correctionRequest, k: K) => (await u.post<U.correctionBody>(`${T}/usage/corrections`, { params: t(id), body: body, key: k })).data,
      /** UM-O5 */ limitSync: async (id: string, reason: string, k: K) => (await u.post<U.limitSyncResponse>(`${T}/usage/limit-sync`, { params: t(id), body: { reason }, key: k })).data,
      /** UM-O2 */ startRecon: async (body: U.reconRequest, k: K) => (await u.post<U.reconStarted>(`${OP}/usage/reconciliation-runs`, { body: body, key: k })).data,
      /** UM-O3 */ getRecon: async (runId: string) => (await u.get<U.ReconRun>(`${OP}/usage/reconciliation-runs/:run_id`, { params: { run_id: runId }, dedupe: false })).data,
      /** UM-O6 */ trialReport: async (month?: string) => (await u.get<U.TrialReport>(`${OP}/usage/reports/trial-usage`, { query: { month } })).data,
      /** UM-O7 */ drift: async () => (await u.get<U.driftBody>(`${OP}/usage/sync-drift`, { query: { limit: 100 } })).data,
    },
    /** CSV downloads (B-O19, UM-O6): fetched through the SDK client, saved with a sanitised name. */
    async csv(template: `/${string}`, query: Record<string, string>): Promise<{ text: string; filename?: string }> {
      const r = await client.get<string>(template, { query, headers: { Accept: 'text/csv' } })
      const cd = r.headers.get('content-disposition') ?? ''
      const m = /filename="?([^";]+)"?/i.exec(cd)
      return { text: typeof r.data === 'string' ? r.data : String(r.data), ...(m?.[1] ? { filename: m[1] } : {}) }
    },
  }
}
export type Ops = ReturnType<typeof createOps>
