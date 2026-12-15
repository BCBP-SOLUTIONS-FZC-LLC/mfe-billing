// Operator routes of the local mock (LLD §19.2): /api/v1/operator/... for Billing, Entitlements, Usage & Metering and
// the IAM tenant directory. A development aid with believable data, NOT a contract (the pinned Swagger is). State
// lives in memory and is reset by restarting the mock. Writes validate only that a reason is present.
import { randomUUID } from 'node:crypto'

const money = (n, c = 'USD') => ({ amount_minor: n, currency: c })
const iso = (d = 0) => new Date(Date.now() + d * 86_400_000).toISOString()
const ACME = { id: '11111111-1111-4111-8111-111111111111', name: 'Acme Corp', slug: 'acme', plan: 'pro', status: 'active' }
const GLOBEX = { id: '22222222-2222-4222-8222-222222222222', name: 'Globex Ltd', slug: 'globex', plan: 'starter', status: 'trial' }
// More tenants, so the directory lookup, the shortfall queue and the per-tenant pages show different situations.
const mk = (n, name, slug, plan, status) => ({ id: `${n}${n}${n}${n}${n}${n}${n}${n}-${n}${n}${n}${n}-4${n}${n}${n}-8${n}${n}${n}-${n.repeat(12)}`, name, slug, plan, status })
const INITECH = mk('3', 'Initech Holdings', 'initech', 'enterprise', 'active')
const UMBRELLA = mk('4', 'Umbrella Works', 'umbrella', 'pro', 'past_due')
const HOOLI = mk('5', 'Hooli Systems', 'hooli', 'starter', 'trial')
const STARK = mk('6', 'Stark Procurement', 'stark', 'enterprise', 'active')
const WAYNE = mk('7', 'Wayne Contracting', 'wayne', 'pro', 'cancelled')
const SOYLENT = mk('8', 'Soylent Supply', 'soylent', 'starter', 'active')
export const TENANTS = [ACME, GLOBEX, INITECH, UMBRELLA, HOOLI, STARK, WAYNE, SOYLENT]
// What differs in each tenant's subscription (ACME is the base). `none`: a trial that never bought, so no billing account.
const PROFILES = {
  [GLOBEX.id]: { none: true },
  [HOOLI.id]: { none: true },
  [INITECH.id]: { plan: 'enterprise', interval: 'year', licensed_seats: 240, unit_price: money(17900), provider: 'stripe', scheduled_reduction: undefined },
  [UMBRELLA.id]: { status: 'past_due', plan: 'pro', licensed_seats: 31, scheduled_reduction: undefined, open_purchases: [{ purchase_id: 'p-umb-1', kind: 'seats', status: 'pending_payment', created_at: iso(-1) }] },
  [STARK.id]: { plan: 'enterprise', interval: 'year', licensed_seats: 120, unit_price: money(17900), scheduled_reduction: undefined },
  [WAYNE.id]: { status: 'cancelled', auto_renew: false, licensed_seats: 18, scheduled_reduction: undefined },
  [SOYLENT.id]: { plan: 'starter', licensed_seats: 9, unit_price: money(3500), provider: 'manual', scheduled_reduction: undefined },
}

const st = {
  version: 4,
  overrides: [{ limit_key: 'api_request_budget_monthly', value: 2_000_000, reason: 'Pilot extension', set_by: 'ops@bcbp.example', record_version: 1, updated_at: iso(-3) }],
  addons: [
    { id: 'ad1', limit_key: 'llm_token_quota_monthly', total_tokens: 5_000_000, consumed_tokens: 1_200_000, remaining_tokens: 3_800_000, status: 'active', removable: false, granted_by: 'checkout', created_at: iso(-20), expires_at: iso(345), record_version: 1 },
    { id: 'ad2', limit_key: 'llm_token_quota_monthly', total_tokens: 1_000_000, consumed_tokens: 0, remaining_tokens: 1_000_000, status: 'active', removable: true, granted_by: 'ops@bcbp.example', reason: 'Goodwill', created_at: iso(-2), expires_at: iso(363), record_version: 1 },
  ],
  trialOverrides: [],
  trialProfile: { plan_code: 'pro', profile: 'standard', starts_at: iso(-10), ends_at: iso(4), record_version: 1, set_by: 'ops@bcbp.example' },
  shortfalls: [
    { id: 'a1b2c3d4-0000-4000-8000-000000000001', tenant_id: ACME.id, limit_key: 'llm_token_quota_monthly', requested: 120_000, available: 80_000, shortfall: 40_000, status: 'open', escalated: false, created_at: iso(-1), record_version: 1 },
    { id: 'a1b2c3d4-0000-4000-8000-000000000002', tenant_id: GLOBEX.id, limit_key: 'llm_token_quota_monthly', requested: 30_000, available: 0, shortfall: 30_000, status: 'open', escalated: true, created_at: iso(-4), record_version: 2 },
    { id: 'a1b2c3d4-0000-4000-8000-000000000004', tenant_id: INITECH.id, limit_key: 'llm_token_quota_monthly', requested: 900_000, available: 650_000, shortfall: 250_000, status: 'under_review', escalated: true, created_at: iso(-2), record_version: 1 },
    { id: 'a1b2c3d4-0000-4000-8000-000000000005', tenant_id: UMBRELLA.id, limit_key: 'llm_token_quota_monthly', requested: 60_000, available: 20_000, shortfall: 40_000, status: 'open', escalated: false, created_at: iso(-3), record_version: 1 },
    { id: 'a1b2c3d4-0000-4000-8000-000000000006', tenant_id: STARK.id, limit_key: 'llm_token_quota_monthly', requested: 15_000, available: 10_000, shortfall: 5_000, status: 'open', auto_accepted: true, escalated: false, created_at: iso(-5), record_version: 1 },
    { id: 'a1b2c3d4-0000-4000-8000-000000000003', tenant_id: ACME.id, limit_key: 'llm_token_quota_monthly', requested: 5_000, available: 4_000, shortfall: 1_000, status: 'resolved', resolution: 'accepted_loss', resolved_at: iso(-6), created_at: iso(-9), record_version: 3 },
  ],
  moreShortfalls: 0,
  invoices: [
    { invoice_id: 'in_1005', number: 'INV-1005', kind: 'token_addon', status: 'open', amount_due: money(9900), amount_paid: money(0), issued_at: iso(-3) },
    { invoice_id: 'in_1004', number: 'INV-1004', kind: 'subscription', status: 'uncollectible', amount_due: money(39800), amount_paid: money(0), issued_at: iso(-35) },
    { invoice_id: 'in_1003', number: 'INV-1003', kind: 'subscription', status: 'draft', amount_due: money(39800), amount_paid: money(0), issued_at: iso(-1) },
    { invoice_id: 'in_1002', number: 'INV-1002', kind: 'seats', status: 'paid', amount_due: money(11500), amount_paid: money(11500), issued_at: iso(-12), paid_at: iso(-12), refunds: [] },
    { invoice_id: 'in_1001', number: 'INV-1001', kind: 'subscription', status: 'paid', amount_due: money(39800), amount_paid: money(39800), issued_at: iso(-42), paid_at: iso(-42), refunds: [{ refund_id: 're_1', amount: money(2000), category: 'goodwill', status: 'succeeded' }] },
  ],
  recon: new Map(),
  certs: [
    { id: 'cert1', provider: 'stripe', status: 'approved', adapter_version: '3.2.0', suite_version: '2026.11', certified_by: 'qa@bcbp.example', reviewed_by: 'ops@bcbp.example', reviewed_at: iso(-30), enabled_for_new_accounts: true },
    { id: 'cert3', provider: 'stripe', status: 'revoked', adapter_version: '3.0.1', suite_version: '2026.06', certified_by: 'qa@bcbp.example', reviewed_by: 'ops@bcbp.example', reviewed_at: iso(-160), enabled_for_new_accounts: false },
    { id: 'cert2', provider: 'manual', status: 'pending_review', adapter_version: '1.0.0', suite_version: '2026.12', certified_by: 'qa@bcbp.example' },
  ],
  paused: false,
  corrections: [{ correction_id: 'cor_1', resource: 'llm_tokens', delta: -20_000, reason: 'Duplicate ingest', operator_id: 'ops@bcbp.example', period_start: iso(-10), applied_revision: 2 }],
}

const withProfile = (id, base) => ({ ...base, tenant_id: id, ...(PROFILES[id] ?? {}) })
const problemBody = (status, errorCode, title = errorCode) => ({ type: 'about:blank', title, status, errorCode })
const page = (items) => ({ items })

function effective() {
  return { plan_code: 'pro', state: 'active', version: st.version, model_tier: 'standard', custom_branding: 'logo', feature_flags: ['sso_enabled'], computed_at: iso(), cause: 'plan_change', limits: { llm_token_quota_monthly: { value: 10_000_000, addon_balance: 4_800_000 }, api_request_budget_monthly: { value: 2_000_000 }, api_rate_limit_rps: { value: 20 }, workflow_template_limit: { value: 50 }, tender_limit: { value: null } }, addon_eligibility: { llm_tokens: { eligible: true } } }
}

/** Returns true when it answered. `send(status, body)` writes JSON; `readBody()` parses the request body. */
export async function operatorRoutes({ method, path, query, headers, send, readBody }) {
  const OP = '/api/v1/operator/'
  if (!path.startsWith(OP)) return false
  const rest = path.slice(OP.length)
  const m = method
  const reasoned = async () => { const b = await readBody(); return b }
  const needReason = (b) => (!b.reason || String(b.reason).trim().length < 3 ? (send(422, problemBody(422, 'VALIDATION_ERROR', 'reason is required')), false) : true)

  // IAM directory (O-8)
  if (rest === 'tenants' && m === 'GET') {
    const q = (query.get('q') ?? '').toLowerCase()
    return send(200, page(TENANTS.filter((t) => !q || t.slug.includes(q) || t.name.toLowerCase().includes(q) || t.id === q))), true
  }

  // Billing, tenant-scoped
  const tm = /^tenants\/([^/]+)\/(.+)$/.exec(rest)
  if (tm) {
    const id = tm[1]
    const sub = tm[2]
    const key = `${m} ${sub}`
    if (key === 'GET subscription' && PROFILES[id]?.none) return send(404, problemBody(404, 'SUBSCRIPTION_NOT_FOUND', 'No billing account')), true
    if (key === 'GET subscription') return send(200, withProfile(id, { tenant_id: id, status: 'active', plan: 'pro', interval: 'month', licensed_seats: 52, auto_renew: true, record_version: 7, provider: 'stripe', billing_subscription_id: 'sub_mock_1', origin: 'checkout', current_period_start: iso(-14), current_period_end: iso(17), unit_price: money(6900), collection_paused: st.paused, actions_available: ['conversion_reversal', 'collection_pause', 'webhook_replay'], caller_permissions: ['commercial.operator.write'], open_purchases: [], scheduled_reduction: { schedule_id: 's1', target_seats: 48, effective_at: iso(17), seats_in_use: 44 },
      ledger: [{ event_type: 'invoice.paid', outcome: 'applied', provider_event_id: 'evt_100', received_at: iso(-12), status: 'processed' }, { event_type: 'charge.failed', outcome: 'error', provider_event_id: 'evt_101', received_at: iso(-3), status: 'failed' }, { event_type: 'customer.updated', provider_event_id: 'evt_102', received_at: iso(-1), status: 'received' }] })), true
    if (key === 'GET invoices') return send(200, { items: st.invoices }), true
    if (key === 'GET entitlements') return send(200, effective()), true
    if (key === 'GET entitlements/overrides') return send(200, st.overrides), true
    if (key === 'GET entitlements/trial-profile') return send(200, st.trialProfile), true
    if (key === 'GET entitlements/trial-overrides') return send(200, st.trialOverrides), true
    if (key === 'GET entitlements/addons') return send(200, st.addons), true
    if (key === 'GET entitlements/addons/drawdowns') return send(200, [{ id: 'dd1', limit_key: 'llm_token_quota_monthly', period_start: iso(-14), tokens_consumed: 1_200_000, recorded_at: iso(-1) }]), true
    if (key === 'GET entitlements/addons/shortfalls') return send(200, page(st.shortfalls.filter((s) => s.tenant_id === id))), true
    if (key === 'GET usage') {
      const month = query.get('month') ?? new Date().toISOString().slice(0, 7)
      return send(200, { tenant_id: id, month, periods: [{ kind: 'monthly', status: 'open', start: iso(-14), end: iso(17), counters: [{ resource: 'llm_tokens', used: 7_400_000, evaluated_limit: 10_000_000 }, { resource: 'api_requests', used: 120_000, evaluated_limit: 2_000_000 }], totals: [{ tokens_total: 7_400_000, api_requests_total: 120_000, ingest_complete: true, revision: 3 }] }], corrections: st.corrections, settlements: [], sync: [{ target: 'entitlements', desired_version: st.version, acked_version: st.version, attempts: 1, frozen: false }, { target: 'gateway', desired_version: st.version, acked_version: st.version - 1, attempts: 4, frozen: true, last_error: 'timeout' }] }), true
    }
    // writes
    const b = m === 'GET' ? {} : await reasoned()
    if (m !== 'GET' && m !== 'DELETE' && !/^(PUT|POST|PATCH)$/.test(m)) return false
    const noReason = /^DELETE entitlements\/trial-(profile|overrides)/.test(key)
    if (m !== 'GET' && !noReason && !needReason(b)) return true
    if (key === 'POST conversions') return send(202, { saga_id: randomUUID(), state: 'pending', provider: b.provider ?? 'manual', billing_subscription_id: 'sub_mock_2' }), true
    if (key === 'POST conversion-reversals') return send(200, { refund_id: 're_' + randomUUID().slice(0, 8), reversal_status: 'reversed' }), true
    if (/^POST conversion-sagas\/[^/]+\/actions$/.test(key)) return send(200, { state: 'retrying' }), true
    if (key === 'PUT collection-pause') { st.paused = b.paused === true; return send(200, { paused: st.paused }), true }
    if (key === 'POST adjustments') return send(201, { adjustment_id: 'adj_' + randomUUID().slice(0, 8), kind: b.kind, amount: b.amount, provider_ref: 'ref_1' }), true
    if (key === 'POST refunds') return send(201, { refund_id: 're_' + randomUUID().slice(0, 8), amount: b.amount, status: 'succeeded' }), true
    if (/^POST invoices\/[^/]+\/disposition$/.test(key)) { const inv = st.invoices.find((i) => i.invoice_id === sub.split('/')[1]); if (inv) inv.status = b.disposition === 'void' ? 'void' : 'open'; return send(200, { invoice_id: sub.split('/')[1], disposition: b.disposition, status: inv?.status ?? 'open', disposed_by: 'ops@bcbp.example', disposed_at: iso() }), true }
    if (key === 'PUT trial-addon-cap') return send(200, { max_packs: b.max_packs, max_amount_minor: b.max_amount_minor, currency: b.currency ?? 'USD', used_packs: 0, used_amount_minor: 0, set_by: 'ops@bcbp.example', set_at: iso() }), true
    const ov = /^(PUT|DELETE) entitlements\/overrides\/([^/]+)$/.exec(key)
    if (ov) { st.overrides = st.overrides.filter((o) => o.limit_key !== ov[2]); if (ov[1] === 'PUT') st.overrides.push({ limit_key: ov[2], value: b.value, reason: b.reason, set_by: 'ops@bcbp.example', record_version: 1, updated_at: iso(), ...(b.expires_at ? { expires_at: b.expires_at } : {}) }); st.version++; return send(ov[1] === 'PUT' ? 200 : 204, ov[1] === 'PUT' ? st.overrides.at(-1) : {}), true }
    if (key === 'PUT entitlements/trial-profile') { st.trialProfile = { ...b, record_version: 2, set_by: 'ops@bcbp.example' }; return send(200, st.trialProfile), true }
    if (key === 'DELETE entitlements/trial-profile') { st.trialProfile = {}; return send(204, {}), true }
    const tov = /^(PUT|DELETE) entitlements\/trial-overrides\/([^/]+)$/.exec(key)
    if (tov) { st.trialOverrides = st.trialOverrides.filter((o) => o.limit_key !== tov[2]); if (tov[1] === 'PUT') st.trialOverrides.push({ limit_key: tov[2], value: b.value, set_by: 'ops@bcbp.example', updated_at: iso() }); return send(tov[1] === 'PUT' ? 200 : 204, tov[1] === 'PUT' ? st.trialOverrides.at(-1) : {}), true }
    if (key === 'POST entitlements/addons') { const a = { id: 'ad' + randomUUID().slice(0, 4), limit_key: b.limit_key, total_tokens: b.total_tokens, consumed_tokens: 0, remaining_tokens: b.total_tokens, status: 'active', removable: true, granted_by: 'ops@bcbp.example', reason: b.reason, created_at: iso(), expires_at: b.expires_at ?? iso(365), record_version: 1 }; st.addons.push(a); st.version++; return send(201, a), true }
    const rmAd = /^DELETE entitlements\/addons\/([^/]+)$/.exec(key)
    if (rmAd) { st.addons = st.addons.filter((a) => a.id !== rmAd[1]); st.version++; return send(204, {}), true }
    const sf = /^PATCH quota-addon-shortfalls\/([^/]+)$/.exec(key)
    if (sf) { const s = st.shortfalls.find((x) => x.id === sf[1]); if (!s) return send(404, problemBody(404, 'NOT_FOUND')), true; if (String(s.record_version) !== headers['if-match']) return send(409, problemBody(409, 'OPTIMISTIC_LOCK_CONFLICT')), true; Object.assign(s, { status: 'resolved', resolution: b.resolution, resolved_at: iso(), record_version: s.record_version + 1 }); return send(200, s), true }
    if (key === 'POST usage/corrections') { const c = { correction_id: 'cor_' + randomUUID().slice(0, 6), resource: b.resource, delta: b.delta, reason: b.reason, operator_id: 'ops@bcbp.example', period_start: iso(-14), applied_revision: 3 }; st.corrections.push(c); return send(201, c), true }
    if (key === 'POST usage/limit-sync') return send(202, { desired_version: ++st.version }), true
    return send(404, problemBody(404, 'ROUTE_NOT_FOUND', `no operator mock for ${m} ${path}`)), true
  }

  // Platform-wide
  if (rest === 'quota-addon-shortfalls' && m === 'GET') { const s = query.get('status'); return send(200, page(st.shortfalls.filter((x) => !s || x.status === s))), true }
  if (rest === 'plans' && m === 'GET') return send(200, [{ code: 'starter', display_name: 'Starter', llm_token_quota_monthly: 1_000_000, api_request_budget_monthly: 100_000, api_rate_limit_rps: 5, workflow_template_limit: 5, tender_limit: 3, model_tier: 'basic', record_version: 1 }, { code: 'pro', display_name: 'Pro', llm_token_quota_monthly: 10_000_000, api_request_budget_monthly: 1_000_000, api_rate_limit_rps: 20, workflow_template_limit: 50, tender_limit: 25, model_tier: 'standard', record_version: 3 }, { code: 'enterprise', display_name: 'Enterprise', model_tier: 'premium', record_version: 2 }]), true
  const rp = /^plans\/([^/]+)\/refresh$/.exec(rest)
  if (rp && m === 'POST') { st.version++; return send(202, { plan_code: rp[1], refreshed: true }), true }

  if (m === 'POST' && (rest === 'billing/reconciliation-runs' || rest === 'usage/reconciliation-runs')) {
    const b = await readBody()
    if (!needReason(b)) return true
    const id = randomUUID()
    const usage = rest.startsWith('usage')
    st.recon.set(id, { usage, created: Date.now(), body: b })
    return send(202, { run_id: id }), true
  }
  const rr = /^(billing|usage)\/reconciliation-runs\/([^/]+)$/.exec(rest)
  if (rr && m === 'GET') {
    const r = st.recon.get(rr[2])
    if (!r) return send(404, problemBody(404, 'NOT_FOUND')), true
    const done = Date.now() - r.created > 4000
    if (rr[1] === 'billing') return send(200, { run_id: rr[2], status: done ? 'completed' : 'running', counts: done ? { checked: 120, mismatched: 2, repaired: r.body.auto_repair ? 2 : 0 } : {}, findings: done ? [{ kind: 'amount_mismatch', tenant_id: ACME.id, auto_repaired: r.body.auto_repair === true }, { kind: 'missing_invoice', tenant_id: GLOBEX.id }] : [] }), true
    return send(200, { run_id: rr[2], status: done ? 'completed' : 'running', month: r.body.month, provider: r.body.provider, totals: done ? { ingested_tokens: 98_000_000, provider_tokens: 98_400_000, delta_tokens: -400_000, delta_pct: -0.41 } : undefined, findings: done ? [{ key: 'tenant:acme', delta_tokens: -300_000, over_threshold: false }, { key: 'tenant:globex', delta_tokens: -100_000, over_threshold: true }] : [] }), true
  }
  if (rest === 'usage/reports/trial-usage' && m === 'GET' && String(headers.accept ?? '').includes('text/csv')) return send(200, 'tenant_id,plan_code,trial_tokens_total\n22222222-2222-4222-8222-222222222222,pro,800000\n', 'text/csv'), true
  if (rest === 'usage/reports/trial-usage' && m === 'GET') return send(200, { month: query.get('month') ?? new Date().toISOString().slice(0, 7), generated_at: iso(), rows: [{ tenant_id: GLOBEX.id, plan_code: 'pro', trial_profile: 'standard', trial_tokens_total: 800_000, trial_profile_tokens_used: 800_000, addon_tokens_used: 0, addons_exhausted_before_conversion: false, second_allocation: false }], thresholds: {} }), true
  if (rest === 'usage/sync-drift' && m === 'GET') return send(200, { items: [{ tenant_id: ACME.id, target: 'gateway', desired_version: st.version, acked_version: st.version - 1, attempts: 4, frozen: true }] }), true
  if (rest === 'billing/reports/invoices.csv' || /^billing\/(reports|exports)\//.test(rest)) return send(200, 'invoice_id,status,amount\nin_1001,paid,398.00\n', 'text/csv'), true

  if (m === 'POST' && rest === 'billing/plan-prices') { const b = await readBody(); if (!needReason(b)) return true; return send(201, { id: randomUUID(), plan: b.plan, interval: b.interval, currency: b.currency, unit_amount_minor: b.unit_amount_minor, effective_from: b.effective_from }), true }
  if (m === 'POST' && rest === 'billing/token-packs') { const b = await readBody(); if (!needReason(b)) return true; return send(201, { pack_code: b.pack_code }), true }
  if (m === 'GET' && rest === 'billing/provider-certifications') return send(200, st.certs), true
  if (m === 'POST' && rest === 'billing/provider-certifications') { const b = await readBody(); if (!needReason(b)) return true; const c = { id: 'cert' + randomUUID().slice(0, 4), provider: b.provider, status: 'pending_review', adapter_version: b.adapter_version, suite_version: b.suite_version, certified_by: 'ops@bcbp.example' }; st.certs.push(c); return send(201, c), true }
  const cc = /^billing\/provider-certifications\/([^/]+)\/(review|revoke)$/.exec(rest)
  if (cc && m === 'POST') { const b = await readBody(); if (!needReason(b)) return true; const c = st.certs.find((x) => x.id === cc[1]); if (!c) return send(404, problemBody(404, 'NOT_FOUND')), true; if (cc[2] === 'revoke') Object.assign(c, { status: 'revoked', revoked_at: iso(), enabled_for_new_accounts: false }); else Object.assign(c, { status: b.decision === 'approve' ? 'approved' : 'rejected', reviewed_by: 'ops@bcbp.example', reviewed_at: iso(), enabled_for_new_accounts: b.decision === 'approve' }); return send(200, c), true }
  const wh = /^billing\/webhook-events\/([^/]+)\/([^/]+)\/replay$/.exec(rest)
  if (wh && m === 'POST') { const b = await readBody(); if (!needReason(b)) return true; return send(202, { replayed: true }), true }

  return send(404, problemBody(404, 'ROUTE_NOT_FOUND', `no operator mock for ${m} ${path}`)), true
}
