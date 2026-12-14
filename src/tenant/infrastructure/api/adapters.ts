// Tenant adapters (LLD §7.2). Every method closes over the session's tenant id: no method takes a tenant
// id, so a page cannot call another tenant's path (LLD §5.2). Each carries its spec ID.
import type { ApiClient } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import { makeHttp, ApiFailure, type Http } from '../../../shared/infrastructure/api/scope'
import type * as B from '../../../shared/infrastructure/api/generated/billing'
import type * as E from '../../../shared/infrastructure/api/generated/entitlements'
import type * as U from '../../../shared/infrastructure/api/generated/usage'
import type { BillingPort, EntitlementsPort, IamPort, Services, UsagePort } from '../../application/ports'
import { mClientAction, mEffectiveSet, mHistory, mInvoice, mPacks, mPaymentMethods, mPlanPreview, mPurchase, mSeatPreview, mSeatUsage, mSubscription, mTenantInfo, mUsage, ZERO_USAGE, mMoney } from './mappers'
import type { Page, PurchaseOutcome } from '../../domain/types'

export const TENANT_PREFIX = '/v1/tenants/:id'

export interface TenantScope {
  readonly client: ApiClient
  /** The session's tenantId; throws if the session has not loaded (a page must not render before it has). */
  readonly tenantId: () => string
}

function page<T, R>(r: { items?: R[]; next_cursor?: string } | undefined, f: (x: R) => T): Page<T> {
  return { items: (r?.items ?? []).map(f), ...(r?.next_cursor ? { nextCursor: r.next_cursor } : {}) }
}

function purchaseOutcome(p: B.PurchaseView, kind: 'seats' | 'addon'): PurchaseOutcome {
  const purchase = mPurchase(p, kind)
  if (purchase.status === 'confirmed') return { kind: 'confirmed', purchase }
  if (purchase.status === 'requires_action') return { kind: 'requires_action', purchase }
  return { kind: 'pending', purchase }
}

export function createBillingAdapter(s: TenantScope, http: Http = makeHttp(s.client, 'billing')): BillingPort {
  const p = () => ({ id: s.tenantId() })
  const T = TENANT_PREFIX
  return {
    /** B-P1 */
    getSubscription: async () => mSubscription((await http.get<B.SubscriptionView>(`${T}/subscription`, { params: p() })).data),
    /** B-P2 */
    startCheckout: async (i, key) => {
      const r = (await http.post<B.CheckoutResult>(`${T}/subscription/checkout`, { params: p(), body: { plan: i.plan, interval: i.interval, licensed_seats: i.seats }, key })).data
      const price = mMoney(r.price)
      return { checkoutUrl: r.checkout_url ?? '', ...(r.expires_at ? { expiresAt: r.expires_at } : {}), ...(price ? { price } : {}) }
    },
    /** B-P3 */
    previewPlanChange: async (target) => mPlanPreview((await http.post<B.PlanChangePreview>(`${T}/subscription/plan-change/preview`, { params: p(), body: { target_plan: target } })).data),
    /** B-P4 */
    changePlan: async (i, key) => {
      const r = await http.post<B.PlanChangeResult>(`${T}/subscription/plan-change`, { params: p(), body: { target_plan: i.target, record_version: i.recordVersion, ...(i.previewId ? { preview_id: i.previewId } : {}) }, key })
      const d = r.data
      if (d.status === 'scheduled') return { kind: 'scheduled', ...(d.effective_at ? { effectiveAt: d.effective_at } : {}) }
      if (d.status === 'pending_payment') return { kind: 'pending_payment' }
      if (d.status === 'requires_action') { const ca = mClientAction(d.client_action); return { kind: 'requires_action', ...(ca ? { clientAction: ca } : {}) } }
      return { kind: 'applied' }
    },
    /** B-P5 */
    cancelPlanChange: async (key) => { await http.delete(`${T}/subscription/plan-change`, { params: p(), key }) },
    /** B-P6 */
    previewSeats: async (add) => mSeatPreview((await http.post<B.SeatPreview>(`${T}/subscription/seats/preview`, { params: p(), body: { add_seats: add } })).data),
    /** B-P7 */
    buySeats: async (i, key) => purchaseOutcome((await http.post<B.PurchaseView>(`${T}/subscription/seats/purchases`, { params: p(), body: { add_seats: i.add, preview_id: i.previewId }, key })).data, 'seats'),
    /** B-P8 */
    getSeatPurchase: async (id) => mPurchase((await http.get<B.PurchaseView>(`${T}/subscription/seats/purchases/:purchase_id`, { params: { ...p(), purchase_id: id } })).data, 'seats'),
    /** B-P9 */
    listSeatPurchases: async (cursor) => page((await http.get<B.List_app_PurchaseView>(`${T}/subscription/seats/purchases`, { params: p(), query: { cursor } })).data, (x: B.PurchaseView) => mPurchase(x, 'seats')),
    /** B-P10 */
    scheduleReduction: async (target, key) => {
      const d = (await http.put<B.ScheduleView>(`${T}/subscription/seats/scheduled-reduction`, { params: p(), body: { target_seats: target }, key })).data
      return { ...(d.schedule_id ? { id: d.schedule_id } : {}), ...(d.target_seats !== undefined ? { targetSeats: d.target_seats } : {}), ...(d.effective_at ? { effectiveAt: d.effective_at } : {}), seatsInUse: d.seats_in_use ?? null }
    },
    /** B-P11 */
    cancelReduction: async (key) => { await http.delete(`${T}/subscription/seats/scheduled-reduction`, { params: p(), key }) },
    /** B-P12 */
    cancel: async (i, key) => { await http.post(`${T}/subscription/cancel`, { params: p(), body: { record_version: i.recordVersion, reason: i.reason, ...(i.comment ? { comment: i.comment } : {}) }, key }) },
    /** B-P13 */
    resume: async (i, key) => { await http.post(`${T}/subscription/resume`, { params: p(), body: { record_version: i.recordVersion }, key }) },
    /** B-P14 */
    reactivate: async (i, key) => {
      const d = (await http.post<B.ReactivationResult>(`${T}/subscription/reactivate`, { params: p(), body: { ...(i.seats ? { licensed_seats: i.seats } : {}), ...(i.interval ? { interval: i.interval } : {}) }, key })).data
      return { kind: d.kind ?? '', paymentUrl: d.payment_url ?? '' }
    },
    /** B-P15 */
    listPaymentMethods: async () => mPaymentMethods((await http.get<B.PaymentMethodList>(`${T}/payment-methods`, { params: p() })).data),
    /** B-P16 */
    createCardSetup: async (key) => {
      const d = (await http.post<{ setup_url?: string }>(`${T}/payment-methods/setup-session`, { params: p(), body: {}, key })).data
      return { setupUrl: d.setup_url ?? '' }
    },
    /** B-P17 */
    listInvoices: async (f) => page((await http.get<B.List_app_InvoiceView>(`${T}/invoices`, { params: p(), query: { status: f.status, kind: f.kind, limit: 20, cursor: f.cursor } })).data, mInvoice),
    /** B-P19; a 404 ROUTE_NOT_FOUND means the environment has token add-ons switched off. */
    getTokenPacks: async () => {
      try {
        return mPacks((await http.get<B.TokenPackCatalog>(`${T}/token-packs`, { params: p() })).data)
      } catch (e) {
        if (e instanceof ApiFailure && e.app.status === 404 && e.app.code === 'ROUTE_NOT_FOUND') return { state: 'off' }
        throw e
      }
    },
    /** B-P20 */
    buyAddon: async (i, key) => purchaseOutcome((await http.post<B.PurchaseView>(`${T}/token-addons/purchases`, { params: p(), body: { pack_code: i.packCode, pack_quantity: i.quantity, accept_terms: true }, key })).data, 'addon'),
    /** B-P21 */
    getAddonPurchase: async (id) => mPurchase((await http.get<B.PurchaseView>(`${T}/token-addons/purchases/:purchase_id`, { params: { ...p(), purchase_id: id } })).data, 'addon'),
    /** B-P22 */
    listAddonPurchases: async (cursor) => page((await http.get<B.List_app_PurchaseView>(`${T}/token-addons/purchases`, { params: p(), query: { cursor } })).data, (x: B.PurchaseView) => mPurchase(x, 'addon')),
    /** B-P23 */
    createAddonPaymentSession: async (id, key) => {
      const d = (await http.post<{ payment_url?: string }>(`${T}/token-addons/purchases/:purchase_id/payment-session`, { params: { ...p(), purchase_id: id }, body: {}, key })).data
      return { paymentUrl: d.payment_url ?? '' }
    },
    /** B-P24 */
    listHistory: async (cursor) => page((await http.get<B.List_app_HistoryView>(`${T}/subscription/history`, { params: p(), query: { cursor, limit: 100 } })).data, mHistory),
    /** B-P25 */
    getContact: async () => contact((await http.get<B.BillingContact>(`${T}/billing-contact`, { params: p() })).data),
    /** B-P26 */
    updateContact: async (c, key) => contact((await http.put<B.BillingContact>(`${T}/billing-contact`, { params: p(), body: { billing_contact_name: c.name, billing_contact_email: c.email, company_name: c.company, country: c.country, tax_id: c.taxId, record_version: c.recordVersion }, key })).data),
  }
}

function contact(d: B.BillingContact) {
  return { ...(d.billing_contact_name ? { name: d.billing_contact_name } : {}), ...(d.billing_contact_email ? { email: d.billing_contact_email } : {}), ...(d.company_name ? { company: d.company_name } : {}), ...(d.country ? { country: d.country } : {}), ...(d.tax_id ? { taxId: d.tax_id } : {}), ...(d.record_version !== undefined ? { recordVersion: d.record_version } : {}) }
}

export function createEntitlementsAdapter(s: TenantScope, http: Http = makeHttp(s.client, 'entitlements')): EntitlementsPort {
  return {
    /** ENT-T1; 404 NOT_FOUND = no snapshot yet (the page shows "limits are being set up"). */
    get: async (o) => {
      try {
        return mEffectiveSet((await http.get<E.EffectiveSetResponse>(`${TENANT_PREFIX}/entitlements`, { params: { id: s.tenantId() }, ...(o?.fresh ? { dedupe: false } : {}) })).data)
      } catch (e) {
        if (e instanceof ApiFailure && e.app.status === 404) return undefined
        throw e
      }
    },
  }
}

export function createUsageAdapter(s: TenantScope, http: Http = makeHttp(s.client, 'usage')): UsagePort {
  return {
    /** UM-T1; 404 TENANT_NOT_METERED = zero usage. */
    get: async () => {
      try {
        return mUsage((await http.get<U.UsageView>(`${TENANT_PREFIX}/usage`, { params: { id: s.tenantId() }, dedupe: false })).data)
      } catch (e) {
        if (e instanceof ApiFailure && e.app.status === 404 && e.app.code === 'TENANT_NOT_METERED') return ZERO_USAGE
        throw e
      }
    },
  }
}

export function createIamAdapter(s: TenantScope, http: Http = makeHttp(s.client, 'iam')): IamPort {
  return {
    /** P-1 */
    getTenant: async () => mTenantInfo((await http.get<Record<string, unknown>>(`${TENANT_PREFIX}`, { params: { id: s.tenantId() } })).data),
    /** P-27 */
    getSeatUsage: async () => mSeatUsage((await http.get<Record<string, unknown>>(`${TENANT_PREFIX}/seat-usage`, { params: { id: s.tenantId() } })).data),
  }
}

export function createServices(s: TenantScope): Services {
  return { billing: createBillingAdapter(s), entitlements: createEntitlementsAdapter(s), usage: createUsageAdapter(s), iam: createIamAdapter(s) }
}
