// Local stand-in for Billing, Entitlements and Usage & Metering (tenant routes here, operator routes in operator.mjs), for developing
// without the services. LLD §19.2. NOT a contract: the pinned Swagger files are. Run: npm run dev:mock
//
// Tenants: the eight of operator.mjs (acme, globex, initech, umbrella, hooli, stark, wayne, soylent), by id or slug, each with its
// own plan, seats, usage, invoices and history (tenants.mjs). An unknown id answers with ACME's data.
// Faults: send `x-mock-fault: <name>` (the dev proxy can add it) or start with MOCK_FAULT=<name>.
//   token-packs-off   404 ROUTE_NOT_FOUND on token packs (feature switched off)
//   not-metered       404 TENANT_NOT_METERED on usage
//   no-entitlements   404 NOT_FOUND on entitlements
//   preview-stale     409 PREVIEW_STALE on the seat purchase
//   timeout           the seat purchase never answers (unknown outcome)
//   server-error      500 on the seat purchase
//   past-due          subscription status past_due
//   cancelled         subscription cancelled with reactivate
//   read-only         actions_available empty
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { operatorRoutes, TENANTS } from './operator.mjs'
import { PLAN_LIMITS, SEEDS } from './tenants.mjs'

const PORT = Number(process.env.MOCK_PORT ?? 8090)
const ENV_FAULT = process.env.MOCK_FAULT
const T = '/api/v1/tenants/'

// One state per tenant, seeded from tenants.mjs and kept in memory (a restart resets it). An id or slug the mock does not
// know falls back to ACME's data, so a shell session with any tenant still shows something.
const states = new Map()
const resolve = (idOrSlug) => TENANTS.find((t) => t.id === idOrSlug || t.slug === idOrSlug)?.slug ?? 'acme'
function stateFor(slug) {
  if (!states.has(slug)) {
    const d = SEEDS[slug]
    states.set(slug, {
      slug, seed: d, seats: d.seats, version: 4, addonBalance: d.addonBalance ?? 0, purchases: new Map(), previews: new Map(),
      plan: d.plan, cancelling: false, scheduledReduction: undefined, planChangeScheduled: undefined, recordVersion: 3,
      contact: d.contact ? { ...d.contact, record_version: 1 } : undefined,
    })
  }
  return states.get(slug)
}
const RANK = { starter: 1, pro: 2, enterprise: 3 }
const STRIPE = 'https://checkout.stripe.com/c/pay/cs_test_mock'
const money = (n) => ({ amount_minor: n, currency: 'USD' })
const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json', ...headers })
  res.end(JSON.stringify(body))
}
const problem = (res, status, errorCode, title = errorCode) => json(res, status, { type: 'about:blank', title, status, errorCode })

function subscription(state, fault) {
  const d = state.seed
  const status = fault === 'past-due' ? 'past_due' : fault === 'cancelled' ? 'cancelled' : d.status
  if (status === 'none') {
    return { status: 'none', trial: true, trial_ends_at: new Date(Date.UTC(2026, 11, 14) + (d.trialEnds ?? 14) * 86_400_000).toISOString(), auto_renew: false, collection_paused: false, open_purchases: [], actions_available: fault === 'read-only' ? [] : ['start_subscription'] }
  }
  const limits = PLAN_LIMITS[state.plan]
  const base = {
    status, plan: state.plan, interval: d.interval, licensed_seats: state.seats, auto_renew: !state.cancelling && status !== 'cancelled', record_version: state.recordVersion,
    ...(state.scheduledReduction ? { scheduled_reduction: state.scheduledReduction } : {}),
    current_period_end: d.interval === 'year' ? '2027-12-01T00:00:00Z' : '2027-01-01T00:00:00Z', unit_price: money(limits.unit),
    ...(d.status === 'past_due' && status === 'past_due' ? { past_due_since: new Date(Date.UTC(2026, 11, 14) - (d.pastDueDays ?? 3) * 86_400_000).toISOString() } : {}),
    ...(d.status === 'cancelled' && status === 'cancelled' ? { cancelled_at: new Date(Date.UTC(2026, 11, 14) - (d.cancelledDays ?? 7) * 86_400_000).toISOString() } : {}),
    open_purchases: [...state.purchases.values()].filter((p) => p.status !== 'confirmed' || !p.done).map(({ purchase_id, status, kind }) => ({ purchase_id, status, kind })),
  }
  const actions = state.cancelling
    ? ['resume', 'buy_seats', 'update_payment_method', 'view_invoices', 'edit_billing_contact']
    : ['change_plan', 'cancel', 'buy_seats', 'schedule_reduction', 'buy_token_addon', 'update_payment_method', 'view_invoices', 'edit_billing_contact']
  if (status === 'cancelled') return { ...base, actions_available: fault === 'read-only' ? [] : ['reactivate', 'view_invoices'] }
  return { ...base, actions_available: fault === 'read-only' ? [] : status === 'past_due' ? ['update_payment_method', 'view_invoices', 'edit_billing_contact'] : actions }
}

// Purchases advance with time, as the real services do, not with reads: confirmed 6 s after creation, in
// force (seats / tokens applied, entitlements version raised) 4 s later. That shows the tracker's
// "processing" → "Payment received — activating" → done path.
function tick() {
  const now = Date.now()
  for (const state of states.values()) for (const p of state.purchases.values()) {
    if (p.status === 'pending_payment' && now - p.created >= 6000) p.status = 'confirmed'
    if (p.status === 'confirmed' && !p.done && now - p.created >= 10000) {
      p.done = true
      if (p.kind === 'seats') state.seats = p.seats_after
      else state.addonBalance += p.tokens
      state.version += 1
    }
  }
}
const view = (p) => ({ purchase_id: p.purchase_id, status: p.status, kind: p.kind, seats_after: p.seats_after })

async function body(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  try { return JSON.parse(Buffer.concat(chunks).toString() || '{}') } catch { return {} }
}

createServer(async (req, res) => {
  tick()
  const url = new URL(req.url, 'http://x')
  const fault = req.headers['x-mock-fault'] ?? ENV_FAULT
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  if (req.method === 'OPTIONS') return (res.writeHead(204, cors), res.end())
  const origEnd = res.end.bind(res)
  const origHead = res.writeHead.bind(res)
  res.writeHead = (s, h = {}) => origHead(s, { ...cors, ...h })
  res.end = origEnd

  if (url.pathname.startsWith('/api/v1/operator/')) {
    const send = (status, payload, type) => {
      if (type === 'text/csv') { res.writeHead(status, { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="invoices-2026-12.csv"' }); return res.end(String(payload)) }
      if (status === 204) { res.writeHead(204); return res.end() }
      return json(res, status, payload)
    }
    const handled = await operatorRoutes({ method: req.method, path: url.pathname, query: url.searchParams, headers: req.headers, send, readBody: () => body(req) })
    if (handled) return
    return problem(res, 404, 'ROUTE_NOT_FOUND', `no operator mock for ${req.method} ${url.pathname}`)
  }
  if (!url.pathname.startsWith(T)) return problem(res, 404, 'ROUTE_NOT_FOUND')
  const [tenantRef, ...restParts] = url.pathname.slice(T.length).split('/')
  const rest = restParts.join('/')
  const state = stateFor(resolve(tenantRef))
  const d = state.seed
  const lim = PLAN_LIMITS[state.plan]
  const meta = TENANTS.find((t) => t.slug === state.slug)
  const m = req.method
  const key = `${m} /${rest}`

  if (key === 'GET /') return json(res, 200, { status: meta.status, plan: state.plan, name: meta.name, slug: meta.slug, ...(d.trial ? { trial_ends_at: new Date(Date.UTC(2026, 11, 14) + (d.trialEnds ?? 14) * 86_400_000).toISOString() } : {}) })
  if (key === 'GET /seat-usage') return json(res, 200, { licensed_seats: state.seats, active_users: d.activeUsers, pending_invitations: d.pending })
  if (key === 'GET /subscription') return json(res, 200, subscription(state, fault))
  if (key === 'GET /entitlements') {
    if (fault === 'no-entitlements') return problem(res, 404, 'NOT_FOUND')
    const flagged = d.status === 'none' ? [] : lim.flags
    return json(res, 200, { plan_code: state.plan, state: d.status === 'cancelled' ? 'cancelled' : 'active', version: state.version, model_tier: lim.tier, custom_branding: lim.branding, feature_flags: flagged, limits: { llm_token_quota_monthly: { value: lim.tokens + state.addonBalance, addon_balance: state.addonBalance }, api_request_budget_monthly: { value: null }, api_rate_limit_rps: { value: lim.rps }, workflow_template_limit: { value: lim.workflows }, tender_limit: { value: lim.tenders } } })
  }
  if (key === 'GET /usage') {
    if (fault === 'not-metered') return problem(res, 404, 'TENANT_NOT_METERED')
    const limit = lim.tokens + state.addonBalance
    const used = d.tokensUsed
    const status = used >= limit ? 'exceeded' : used >= limit * 0.8 ? 'warning' : 'ok'
    return json(res, 200, { period: { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z', kind: 'monthly' }, freshness: { as_of: new Date().toISOString(), ingest_lag_seconds: 2 }, resources: { llm_tokens: { used, limit, remaining: Math.max(0, limit - used), status, activation: { active: true } }, api_requests: { used: d.apiUsed, unlimited: true, status: 'unlimited' } } })
  }
  if (key === 'GET /token-packs') {
    if (fault === 'token-packs-off') return problem(res, 404, 'ROUTE_NOT_FOUND')
    if (d.status !== 'active' || fault === 'cancelled' || fault === 'past-due') return json(res, 200, { resource: 'llm_tokens', eligible: false, ineligible_reason: 'not_available', items: [] })
    return json(res, 200, { resource: 'llm_tokens', eligible: true, items: [{ pack_code: 'p10', tokens: 10_000_000, price: money(4000) }, { pack_code: 'p50', tokens: 50_000_000, price: money(18000) }], terms: { non_refundable: true, expires_after_months: 12 } })
  }
  if (key === 'POST /subscription/seats/preview') {
    const b = await body(req)
    const add = Math.max(1, Math.min(1000, Math.floor(Number(b.add_seats) || 1)))
    const p = { preview_id: randomUUID(), seats_before: state.seats, seats_after: state.seats + add, amount_due_now: money(add * lim.seatNow), expires_at: new Date(Date.now() + 10 * 60_000).toISOString() }
    state.previews.set(p.preview_id, p)
    return json(res, 200, p)
  }
  if (key === 'POST /subscription/seats/purchases') {
    if (fault === 'timeout') return // never answers
    if (fault === 'server-error') return problem(res, 500, 'INTERNAL')
    if (fault === 'preview-stale') return problem(res, 409, 'PREVIEW_STALE')
    const b = await body(req)
    const prev = state.previews.get(b.preview_id)
    if (!prev) return problem(res, 409, 'PREVIEW_STALE')
    const p = { purchase_id: randomUUID(), status: 'pending_payment', kind: 'seats', seats_after: prev.seats_after, created: Date.now(), done: false }
    state.purchases.set(p.purchase_id, p)
    return json(res, 202, { purchase_id: p.purchase_id, status: p.status, kind: 'seats', seats_after: p.seats_after })
  }
  if (key === 'POST /token-addons/purchases') {
    const b = await body(req)
    if (b.accept_terms !== true) return problem(res, 400, 'TERMS_NOT_ACCEPTED')
    const tokens = b.pack_code === 'p50' ? 50_000_000 : 10_000_000
    const p = { purchase_id: randomUUID(), status: 'pending_payment', kind: 'addon', tokens: tokens * (b.pack_quantity ?? 1), created: Date.now(), done: false }
    state.purchases.set(p.purchase_id, p)
    return json(res, 202, { purchase_id: p.purchase_id, status: p.status, kind: 'addon' })
  }
  const one = /^(?:subscription\/seats|token-addons)\/purchases\/([^/]+)$/.exec(rest)
  if (m === 'GET' && one) {
    const p = state.purchases.get(one[1])
    return p ? json(res, 200, view(p)) : problem(res, 404, 'NOT_FOUND')
  }
  if (/^(subscription\/seats|token-addons)\/purchases$/.test(rest) && m === 'GET') return json(res, 200, { items: [...state.purchases.values()].map(view) })
  if (key === 'GET /payment-methods') return d.status === 'none' ? problem(res, 404, 'SUBSCRIPTION_NOT_FOUND') : json(res, 200, { can_manage: true, items: d.methods })
  if (key === 'GET /invoices') return json(res, 200, { items: d.invoices, next_cursor: null })
  if (key === 'GET /subscription/history') return json(res, 200, { items: d.history })
  if (key === 'GET /billing-contact') return state.contact ? json(res, 200, state.contact) : problem(res, 404, 'SUBSCRIPTION_NOT_FOUND')
  if (key === 'PUT /billing-contact') {
    const b = await body(req)
    if (b.record_version !== state.contact.record_version) return problem(res, 409, 'VERSION_CONFLICT')
    state.contact = { ...state.contact, ...b, record_version: state.contact.record_version + 1 }
    return json(res, 200, state.contact)
  }
  // Plan changes: an upgrade is charged now and applies at once; a downgrade is scheduled for the period end.
  if (key === 'POST /subscription/plan-change/preview') {
    const b = await body(req)
    if (!RANK[b.target_plan]) return problem(res, 422, 'VALIDATION_FAILED')
    if (b.target_plan === state.plan) return problem(res, 409, 'SAME_PLAN')
    const up = RANK[b.target_plan] > RANK[state.plan]
    const p = { preview_id: randomUUID(), target_plan: b.target_plan, direction: up ? 'upgrade' : 'downgrade', expires_at: new Date(Date.now() + 600_000).toISOString(), ...(up ? { amount_due_now: money(46000) } : { effective_at: '2027-01-01T00:00:00Z' }), next_renewal_amount: money(up ? 9900 : 3900), check: { allowed: true, blockers: [] } }
    state.previews.set(p.preview_id, p)
    return json(res, 200, p)
  }
  if (key === 'POST /subscription/plan-change') {
    const b = await body(req)
    if (b.record_version !== state.recordVersion) return problem(res, 409, 'VERSION_CONFLICT')
    const prev = state.previews.get(b.preview_id)
    if (!prev) return problem(res, 409, 'PREVIEW_STALE')
    if (prev.direction === 'downgrade') { state.planChangeScheduled = prev.target_plan; return json(res, 200, { status: 'scheduled', effective_at: prev.effective_at }) }
    state.plan = prev.target_plan; state.recordVersion += 1; state.version += 1
    return json(res, 200, { status: 'applied' })
  }
  if (key === 'DELETE /subscription/plan-change') { state.planChangeScheduled = undefined; return (res.writeHead(204), res.end()) }
  // Seat reductions are scheduled for the period end and can be cancelled before it.
  if (key === 'PUT /subscription/seats/scheduled-reduction') {
    const b = await body(req)
    if (!(b.target_seats >= 1 && b.target_seats < state.seats)) return problem(res, 422, 'VALIDATION_FAILED')
    if (b.target_seats < 43) return problem(res, 409, 'SEATS_BELOW_IN_USE')
    state.scheduledReduction = { schedule_id: randomUUID(), target_seats: b.target_seats, effective_at: '2027-01-01T00:00:00Z', seats_in_use: 43, status: 'scheduled' }
    return json(res, 200, state.scheduledReduction)
  }
  if (key === 'DELETE /subscription/seats/scheduled-reduction') { state.scheduledReduction = undefined; return (res.writeHead(204), res.end()) }
  if (key === 'POST /subscription/cancel') {
    const b = await body(req)
    if (b.record_version !== state.recordVersion) return problem(res, 409, 'VERSION_CONFLICT')
    state.cancelling = true; state.recordVersion += 1
    return (res.writeHead(204), res.end())
  }
  if (key === 'POST /subscription/resume') {
    const b = await body(req)
    if (b.record_version !== state.recordVersion) return problem(res, 409, 'VERSION_CONFLICT')
    state.cancelling = false; state.recordVersion += 1
    return (res.writeHead(204), res.end())
  }
  // Hosted provider pages: only the allow-listed hosts, the way the real services return them.
  if (key === 'POST /subscription/checkout') return json(res, 200, { checkout_url: STRIPE, expires_at: new Date(Date.now() + 1_800_000).toISOString() })
  if (key === 'POST /subscription/reactivate') return json(res, 200, { kind: 'payment_required', payment_url: STRIPE })
  if (key === 'POST /payment-methods/setup-session') return json(res, 200, { setup_url: 'https://billing.stripe.com/p/session/test_mock' })
  if (/^POST \/token-addons\/purchases\/[^/]+\/payment-session$/.test(key)) return json(res, 200, { payment_url: STRIPE })
  if (/^GET \/invoices\/[^/]+\/download$/.test(key)) return json(res, 200, { url: 'https://invoice.stripe.com/i/mock/pdf' })
  return problem(res, 404, 'ROUTE_NOT_FOUND', `no mock for ${m} ${url.pathname}`)
}).listen(PORT, () => console.log(`mock-commercial on http://localhost:${PORT}${T}:id/… (fault: ${ENV_FAULT ?? 'none'})`))
