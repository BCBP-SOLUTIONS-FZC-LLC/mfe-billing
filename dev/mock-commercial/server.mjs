// Local stand-in for Billing, Entitlements and Usage & Metering (tenant routes here, operator routes in operator.mjs), for developing
// without the services. LLD §19.2. NOT a contract: the pinned Swagger files are. Run: npm run dev:mock
//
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
import { operatorRoutes } from './operator.mjs'

const PORT = Number(process.env.MOCK_PORT ?? 8090)
const ENV_FAULT = process.env.MOCK_FAULT
const T = '/api/v1/tenants/'

const state = { seats: 50, version: 4, addonBalance: 0, purchases: new Map(), previews: new Map() }
const money = (n) => ({ amount_minor: n, currency: 'USD' })
const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json', ...headers })
  res.end(JSON.stringify(body))
}
const problem = (res, status, errorCode, title = errorCode) => json(res, status, { type: 'about:blank', title, status, errorCode })

function subscription(fault) {
  const base = { status: 'active', plan: 'pro', interval: 'month', licensed_seats: state.seats, auto_renew: true, record_version: 3, current_period_end: '2027-01-01T00:00:00Z', unit_price: money(6900), open_purchases: [...state.purchases.values()].filter((p) => p.status !== 'confirmed' || !p.done).map(({ purchase_id, status, kind }) => ({ purchase_id, status, kind })) }
  const actions = ['change_plan', 'cancel', 'buy_seats', 'schedule_reduction', 'buy_token_addon', 'update_payment_method', 'view_invoices', 'edit_billing_contact']
  if (fault === 'past-due') return { ...base, status: 'past_due', actions_available: actions }
  if (fault === 'cancelled') return { ...base, status: 'cancelled', actions_available: ['reactivate', 'view_invoices'] }
  return { ...base, actions_available: fault === 'read-only' ? [] : actions }
}

// Purchases advance with time, as the real services do, not with reads: confirmed 6 s after creation, in
// force (seats / tokens applied, entitlements version raised) 4 s later. That shows the tracker's
// "processing" → "Payment received — activating" → done path.
function tick() {
  const now = Date.now()
  for (const p of state.purchases.values()) {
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
  const rest = url.pathname.slice(T.length).split('/').slice(1).join('/')
  const m = req.method
  const key = `${m} /${rest}`

  if (key === 'GET /') return json(res, 200, { status: 'active', plan: 'pro', name: 'Acme', slug: 'acme' })
  if (key === 'GET /seat-usage') return json(res, 200, { licensed_seats: state.seats, active_users: 40, pending_invitations: 3 })
  if (key === 'GET /subscription') return json(res, 200, subscription(fault))
  if (key === 'GET /entitlements') {
    if (fault === 'no-entitlements') return problem(res, 404, 'NOT_FOUND')
    return json(res, 200, { plan_code: 'pro', state: 'active', version: state.version, model_tier: 'standard', custom_branding: 'logo', feature_flags: ['sso_enabled'], limits: { llm_token_quota_monthly: { value: 10_000_000 + state.addonBalance, addon_balance: state.addonBalance }, api_request_budget_monthly: { value: null }, api_rate_limit_rps: { value: 20 }, workflow_template_limit: { value: 10 }, tender_limit: { value: null } } })
  }
  if (key === 'GET /usage') {
    if (fault === 'not-metered') return problem(res, 404, 'TENANT_NOT_METERED')
    const limit = 10_000_000 + state.addonBalance
    return json(res, 200, { period: { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z', kind: 'monthly' }, freshness: { as_of: new Date().toISOString(), ingest_lag_seconds: 2 }, resources: { llm_tokens: { used: 8_500_000, limit, remaining: limit - 8_500_000, status: 'warning', activation: { active: true } }, api_requests: { used: 120, unlimited: true, status: 'unlimited' } } })
  }
  if (key === 'GET /token-packs') {
    if (fault === 'token-packs-off') return problem(res, 404, 'ROUTE_NOT_FOUND')
    return json(res, 200, { eligible: true, items: [{ pack_code: 'p10', tokens: 10_000_000, price: money(4000) }, { pack_code: 'p50', tokens: 50_000_000, price: money(18000) }], terms: { non_refundable: true, expires_after_months: 12 } })
  }
  if (key === 'POST /subscription/seats/preview') {
    const b = await body(req)
    const add = Math.max(1, Math.min(1000, Math.floor(Number(b.add_seats) || 1)))
    const p = { preview_id: randomUUID(), seats_before: state.seats, seats_after: state.seats + add, amount_due_now: money(add * 2300), expires_at: new Date(Date.now() + 10 * 60_000).toISOString() }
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
  if (key === 'GET /payment-methods') return json(res, 200, { items: [{ id: 'pm1', brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2028, is_default: true }] })
  if (key === 'GET /invoices') return json(res, 200, { items: [{ invoice_id: 'in_1', number: 'INV-0001', status: 'paid', total: money(39800), issued_at: '2026-12-01T00:00:00Z', hosted_invoice_url: 'https://invoice.stripe.com/i/mock' }] })
  if (key === 'GET /subscription/history') return json(res, 200, { items: [
    { occurred_at: '2026-12-01T09:00:00Z', from_status: 'active', to_status: 'active', from_seats: 45, to_seats: 50, cause: 'seats_purchased', actor: 'customer' },
    { occurred_at: '2026-06-01T09:00:00Z', from_status: 'none', to_status: 'active', to_plan: 'pro', to_seats: 45, cause: 'checkout_completed', actor: 'customer' },
  ] })
  if (key === 'GET /billing-contact') return json(res, 200, { name: 'Acme Finance', email: 'finance@acme.example', record_version: 1 })
  return problem(res, 404, 'ROUTE_NOT_FOUND', `no mock for ${m} ${url.pathname}`)
}).listen(PORT, () => console.log(`mock-commercial on http://localhost:${PORT}${T}:id/… (fault: ${ENV_FAULT ?? 'none'})`))
