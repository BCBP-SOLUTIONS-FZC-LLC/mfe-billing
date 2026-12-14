import type { IdempotencyKey } from '../../shared/domain/idempotency'
import type {
  BillingContact, CheckoutSession, EffectiveSet, HistoryItem, Invoice, PacksResult, Page, PaymentMethods, PlanChangeOutcome,
  PlanChangePreview, Purchase, ScheduledReduction, SeatPreview, SeatUsage, Subscription, TenantInfo, Usage, PurchaseOutcome,
} from '../domain/types'

export interface BillingPort {
  getSubscription(): Promise<Subscription>
  startCheckout(i: { plan: string; interval: 'month' | 'year'; seats: number }, key: IdempotencyKey): Promise<CheckoutSession>
  previewPlanChange(target: string): Promise<PlanChangePreview>
  changePlan(i: { target: string; recordVersion: number; previewId?: string }, key: IdempotencyKey): Promise<PlanChangeOutcome>
  cancelPlanChange(key: IdempotencyKey): Promise<void>
  previewSeats(add: number): Promise<SeatPreview>
  buySeats(i: { add: number; previewId: string }, key: IdempotencyKey): Promise<PurchaseOutcome>
  getSeatPurchase(id: string): Promise<Purchase>
  listSeatPurchases(cursor?: string): Promise<Page<Purchase>>
  scheduleReduction(target: number, key: IdempotencyKey): Promise<ScheduledReduction>
  cancelReduction(key: IdempotencyKey): Promise<void>
  cancel(i: { recordVersion: number; reason: string; comment?: string }, key: IdempotencyKey): Promise<void>
  resume(i: { recordVersion: number }, key: IdempotencyKey): Promise<void>
  reactivate(i: { seats?: number; interval?: 'month' | 'year' }, key: IdempotencyKey): Promise<{ kind: string; paymentUrl: string }>
  listPaymentMethods(): Promise<PaymentMethods>
  createCardSetup(key: IdempotencyKey): Promise<{ setupUrl: string }>
  listInvoices(f: { status?: string; kind?: string; cursor?: string }): Promise<Page<Invoice>>
  getTokenPacks(): Promise<PacksResult>
  buyAddon(i: { packCode: string; quantity: number }, key: IdempotencyKey): Promise<PurchaseOutcome>
  getAddonPurchase(id: string): Promise<Purchase>
  listAddonPurchases(cursor?: string): Promise<Page<Purchase>>
  createAddonPaymentSession(id: string, key: IdempotencyKey): Promise<{ paymentUrl: string }>
  listHistory(cursor?: string): Promise<Page<HistoryItem>>
  getContact(): Promise<BillingContact>
  updateContact(c: BillingContact & { recordVersion: number }, key: IdempotencyKey): Promise<BillingContact>
}
export interface EntitlementsPort {
  get(o?: { fresh?: boolean }): Promise<EffectiveSet | undefined>
}
export interface UsagePort {
  get(): Promise<Usage>
}
export interface IamPort {
  getTenant(): Promise<TenantInfo>
  getSeatUsage(): Promise<SeatUsage>
}
export interface Services {
  readonly billing: BillingPort
  readonly entitlements: EntitlementsPort
  readonly usage: UsagePort
  readonly iam: IamPort
}
