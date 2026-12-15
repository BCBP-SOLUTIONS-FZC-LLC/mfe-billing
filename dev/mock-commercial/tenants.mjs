// Tenant-side seed data for the local mock: what each of the eight tenants (operator.mjs) looks like to its own users.
// Believable and varied on purpose, so every page shows more than one situation: a healthy pro tenant, a trial that never
// bought, an enterprise tenant on a yearly plan, past due, cancelled, a small starter and a tenant near its limits.
// NOT a contract (the pinned Swagger files are) and not real data. An id the mock does not know falls back to ACME's data.
const m = (n) => ({ amount_minor: n, currency: 'USD' })
const day = (d) => new Date(Date.UTC(2026, 11, 14) + d * 86_400_000).toISOString()

/** What each plan includes. `null` is unlimited. */
export const PLAN_LIMITS = {
  starter: { tokens: 2_000_000, rps: 5, workflows: 3, tenders: 25, flags: [], branding: 'none', tier: 'basic', unit: 3500, month: 3900, seatNow: 1200 },
  pro: { tokens: 10_000_000, rps: 20, workflows: 10, tenders: null, flags: ['sso_enabled'], branding: 'logo', tier: 'standard', unit: 6900, month: 9900, seatNow: 2300 },
  enterprise: { tokens: 50_000_000, rps: 100, workflows: null, tenders: null, flags: ['sso_enabled', 'audit_export', 'custom_domain'], branding: 'logo', tier: 'premium', unit: 17900, month: 29900, seatNow: 6000 },
}

const card = (brand, last4, mm, yy) => [{ id: 'pm1', brand, last4, exp_month: mm, exp_year: yy, is_default: true }]
const inv = (n, status, total, issued, extra = {}) => ({ invoice_id: `in_${n}`, number: `INV-${n}`, status, total: m(total), issued_at: day(issued), hosted_invoice_url: `https://invoice.stripe.com/i/mock/${n}`, ...extra })
const hist = (d, from, to, cause, extra = {}) => ({ occurred_at: day(d), from_status: from, to_status: to, cause, actor: 'customer', ...extra })

/** Keyed by tenant slug (see TENANTS in operator.mjs for the ids). */
export const SEEDS = {
  acme: {
    plan: 'pro', status: 'active', interval: 'month', seats: 50, activeUsers: 40, pending: 3, tokensUsed: 8_500_000, apiUsed: 120,
    contact: { billing_contact_name: 'Acme Finance', billing_contact_email: 'finance@acme.example', company_name: 'Acme Corp', country: 'US', tax_id: '' },
    methods: card('visa', '4242', 12, 2028),
    invoices: [inv('0001', 'paid', 39800, -13), inv('0000', 'paid', 31050, -44)],
    history: [hist(-13, 'active', 'active', 'seats_purchased', { from_seats: 45, to_seats: 50 }), hist(-196, 'none', 'active', 'checkout_completed', { to_plan: 'pro', to_seats: 45 })],
  },
  globex: { plan: 'starter', status: 'none', trial: true, trialEnds: 9, seats: 10, activeUsers: 7, pending: 1, tokensUsed: 640_000, apiUsed: 40, methods: [], invoices: [], history: [], contact: undefined },
  initech: {
    plan: 'enterprise', status: 'active', interval: 'year', seats: 240, activeUsers: 212, pending: 11, tokensUsed: 31_200_000, apiUsed: 48_000,
    contact: { billing_contact_name: 'Initech Accounts Payable', billing_contact_email: 'ap@initech.example', company_name: 'Initech Holdings', country: 'GB', tax_id: 'GB123456789' },
    methods: card('mastercard', '4444', 3, 2029),
    invoices: [inv('2210', 'paid', 4296000, -120), inv('2188', 'paid', 214800, -60, { kind: 'seats' })],
    history: [hist(-60, 'active', 'active', 'seats_purchased', { from_seats: 230, to_seats: 240 }), hist(-420, 'none', 'active', 'checkout_completed', { to_plan: 'enterprise', to_seats: 230 })],
  },
  umbrella: {
    plan: 'pro', status: 'past_due', interval: 'month', seats: 31, activeUsers: 29, pending: 0, tokensUsed: 9_900_000, apiUsed: 300, pastDueDays: 6,
    contact: { billing_contact_name: 'Umbrella Billing', billing_contact_email: 'billing@umbrella.example', company_name: 'Umbrella Works', country: 'US', tax_id: '' },
    methods: card('visa', '0341', 11, 2026),
    invoices: [inv('3301', 'open', 21390, -6, { amount_due: m(21390) }), inv('3290', 'paid', 21390, -36)],
    history: [hist(-6, 'active', 'past_due', 'payment_failed', { actor: 'system' }), hist(-300, 'none', 'active', 'checkout_completed', { to_plan: 'pro', to_seats: 31 })],
  },
  hooli: { plan: 'starter', status: 'none', trial: true, trialEnds: 2, seats: 5, activeUsers: 5, pending: 4, tokensUsed: 1_950_000, apiUsed: 10, methods: [], invoices: [], history: [], contact: undefined },
  stark: {
    plan: 'enterprise', status: 'active', interval: 'year', seats: 120, activeUsers: 118, pending: 2, tokensUsed: 48_900_000, apiUsed: 91_000,
    contact: { billing_contact_name: 'Stark Procurement Finance', billing_contact_email: 'finance@stark.example', company_name: 'Stark Procurement', country: 'US', tax_id: '12-3456789' },
    methods: card('amex', '0005', 8, 2028),
    invoices: [inv('4100', 'paid', 2148000, -200)],
    history: [hist(-200, 'none', 'active', 'checkout_completed', { to_plan: 'enterprise', to_seats: 120 })],
    addonBalance: 20_000_000,
  },
  wayne: {
    plan: 'pro', status: 'cancelled', interval: 'month', seats: 18, activeUsers: 6, pending: 0, tokensUsed: 120_000, apiUsed: 8, cancelledDays: 21,
    contact: { billing_contact_name: 'Wayne Contracting', billing_contact_email: 'accounts@wayne.example', company_name: 'Wayne Contracting', country: 'US', tax_id: '' },
    methods: card('visa', '1881', 5, 2027),
    invoices: [inv('5120', 'paid', 12420, -52)],
    history: [hist(-21, 'active', 'cancelled', 'subscription_cancelled'), hist(-400, 'none', 'active', 'checkout_completed', { to_plan: 'pro', to_seats: 18 })],
  },
  soylent: {
    plan: 'starter', status: 'active', interval: 'month', seats: 9, activeUsers: 9, pending: 0, tokensUsed: 1_980_000, apiUsed: 2_400,
    contact: { billing_contact_name: 'Soylent Supply', billing_contact_email: 'ar@soylent.example', company_name: 'Soylent Supply', country: 'CA', tax_id: '' },
    methods: card('visa', '4012', 9, 2027),
    invoices: [inv('6001', 'paid', 31500, -9), inv('5990', 'paid', 31500, -40)],
    history: [hist(-200, 'none', 'active', 'checkout_completed', { to_plan: 'starter', to_seats: 9 })],
  },
}
