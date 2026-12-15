import type { Action, EffectiveSet, LimitKey, MeterStatus, Subscription, SeatUsage, Usage } from './types'

/** COM-UX-1 and COM-UX-12: the server decides which actions exist; read-only disables all but reactivate. */
export function canAct(sub: Pick<Subscription, 'actions'> | undefined, action: Action, readOnly: boolean): boolean {
  if (!sub?.actions.has(action)) return false
  return !(readOnly && action !== 'reactivate')
}

/** Spec §2.7: the two controls the UI hides in read-only although Billing may list them. */
export const hiddenInReadOnly = (action: Action): boolean => action === 'edit_billing_contact' || action === 'update_payment_method'

/** Display fallback only; the server's `status` wins when present. */
export function meterState(used: number, limit: number | null): MeterStatus {
  if (limit === null) return 'unlimited'
  if (limit <= 0) return used > 0 ? 'exceeded' : 'ok'
  const pct = used / limit
  return pct >= 1 ? 'exceeded' : pct >= 0.8 ? 'warning' : 'ok'
}

export function planBase(value: number | null, addonBalance: number | undefined): number | null {
  return value === null ? null : value - (addonBalance ?? 0)
}

export const minSeats = (s: Pick<SeatUsage, 'activeUsers' | 'pendingInvitations'>): number => Math.max(s.activeUsers + s.pendingInvitations, 1)

/** The target of mfe-admin's seat-full hand-off (spec §5.4). */
export const buySeatsPrefill = (s: SeatUsage, licensed: number): number => Math.max(s.activeUsers + s.pendingInvitations + 1 - licensed, 1)

export const clampBuySeats = (n: number, licensed: number): number => Math.min(Math.max(Math.trunc(n) || 1, 1), 1000, Math.max(100000 - licensed, 1))

const RANK: Readonly<Record<string, number>> = { starter: 1, pro: 2, enterprise: 3 }
export function planDirection(from: string | undefined, to: string): 'upgrade' | 'downgrade' | 'same' | 'ask-server' {
  const a = from ? RANK[from] : undefined
  const b = RANK[to]
  if (a === undefined || b === undefined) return 'ask-server'
  return b > a ? 'upgrade' : b < a ? 'downgrade' : 'same'
}

export const trialLayout = (s: Pick<Subscription, 'status' | 'trial'>): boolean => s.status === 'none' && s.trial

export type ActivationKind =
  | { kind: 'seats'; seatsAfter: number; licensedSeats: number }
  | { kind: 'addon'; limitBefore: number | null; usage: Usage }
  | { kind: 'plan'; targetPlan: string; sub: Subscription; entVersionBefore: number; ent: EffectiveSet | undefined }

/** Spec §2.5: paid is not in force until this passes. */
export function activationDone(a: ActivationKind): boolean {
  switch (a.kind) {
    case 'seats':
      return a.licensedSeats >= a.seatsAfter
    case 'addon': {
      const t = a.usage.tokens
      if (!t.activation?.active) return false
      if (a.limitBefore === null || t.limit === null) return false
      return t.limit > a.limitBefore
    }
    case 'plan':
      return a.sub.status === 'active' && a.sub.plan === a.targetPlan && (a.ent?.version ?? 0) > a.entVersionBefore
  }
}

const CANCEL_LABELS: Readonly<Record<string, string>> = {
  dunning_exhausted: 'cancel.dunning',
  customer: 'cancel.customer',
  auto_renew_off: 'cancel.autoRenewOff',
}
/** COM-UX-13: only the fixed mapping; anything else (incl. operator_reversal) is the generic text. */
export const cancellationKey = (reason: string | undefined): string => (reason && CANCEL_LABELS[reason]) || 'cancel.generic'

export interface LimitRow {
  readonly key: string
  readonly limit: number | null | undefined
  readonly used?: number
  readonly base?: number | null
  readonly addon?: number
  readonly kind: 'count' | 'rate' | 'text'
  readonly text?: string
}
/** The nine rows of spec §6 F1; rows without a source of "used" show the limit only. */
export function buildLimitRows(ent: EffectiveSet | undefined, usage: Usage | undefined, seats: SeatUsage | undefined, licensed: number | undefined): LimitRow[] {
  const L = (k: LimitKey) => ent?.limits[k]
  const tokens = L('llm_token_quota_monthly')
  const rows: LimitRow[] = [
    { key: 'tokens', kind: 'count', limit: tokens?.value, ...(usage ? { used: usage.tokens.used } : {}), ...(tokens ? { base: planBase(tokens.value, tokens.addonBalance) } : {}), ...(tokens?.addonBalance ? { addon: tokens.addonBalance } : {}) },
    { key: 'apiRequests', kind: 'count', limit: L('api_request_budget_monthly')?.value, ...(usage ? { used: usage.api.used } : {}) },
    { key: 'apiRate', kind: 'rate', limit: L('api_rate_limit_rps')?.value },
    { key: 'workflowTemplates', kind: 'count', limit: L('workflow_template_limit')?.value },
    { key: 'tenders', kind: 'count', limit: L('tender_limit')?.value },
    { key: 'seats', kind: 'count', limit: licensed, ...(seats ? { used: seats.activeUsers + seats.pendingInvitations } : {}) },
  ]
  if (ent) {
    rows.push({ key: 'modelTier', kind: 'text', limit: undefined, text: ent.modelTier })
    rows.push({ key: 'sso', kind: 'text', limit: undefined, text: ent.featureFlags.has('sso_enabled') ? 'included' : 'notIncluded' })
    rows.push({ key: 'branding', kind: 'text', limit: undefined, text: ent.customBranding === 'none' ? 'notIncluded' : 'logo' })
  }
  return rows
}
