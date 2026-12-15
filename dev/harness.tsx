// DEV ONLY (npm run dev:harness): the tenant `billing` remote without a shell. It starts the SDK's test
// platform (a signed-in session with the chosen role's permissions), mounts the real App at
// /t/acme/billing, and sends /api/* to dev/mock-commercial through the dev server's proxy. Nothing
// here is part of `npm run build`: rsbuild.config.ts adds this page only when BILLING_HARNESS=1.
//
// Query parameters (the toolbar sets them): role=owner|admin, readonly=1,
// fault=<a mock fault: token-packs-off, not-metered, no-entitlements, preview-stale, timeout, server-error, past-due, cancelled, read-only>.
import { createRoot } from 'react-dom/client'
import App from '../src/tenant/App'
import { ADMIN, OWNER, startPlatform, TENANT_ID } from '../test/fixtures/platform'

const params = new URLSearchParams(window.location.search)
const ROLES = { owner: OWNER, admin: ADMIN } as const
const role = (params.get('role') ?? 'owner') as keyof typeof ROLES
const readOnly = params.get('readonly') === '1'
const fault = params.get('fault') ?? ''
const FAULTS = ['', 'token-packs-off', 'not-metered', 'no-entitlements', 'preview-stale', 'timeout', 'server-error', 'past-due', 'cancelled', 'read-only']

// The mock reads its fault from a header; the page sets it on every /api call.
const realFetch = window.fetch.bind(window)
window.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.href)
  if (!fault || !url.pathname.startsWith('/api/')) return realFetch(input, init)
  const headers = new Headers(input instanceof Request ? input.headers : init?.headers)
  headers.set('x-mock-fault', fault)
  return realFetch(input, { ...init, headers })
}

const platform = startPlatform({
  permissions: ROLES[role] ?? OWNER,
  user: { id: role === 'owner' ? 'u-ada' : 'u-bob', email: 'dev@example.com', displayName: `Dev ${role}` } as never,
  context: { tenantId: TENANT_ID, slug: 'acme', roles: [role === 'owner' ? 'tenant_owner' : 'tenant_admin'], ...(readOnly ? { readOnly: true } : {}) } as never,
})

const bar = document.createElement('form')
bar.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:9999;display:flex;gap:8px;align-items:center;padding:6px 10px;font:12px system-ui;background:#111;color:#fff;border-radius:8px;opacity:.92'
bar.innerHTML = `<strong>harness</strong>
  <label>role <select name="role">${Object.keys(ROLES).map((r) => `<option ${r === role ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
  <label><input type="checkbox" name="readonly" value="1" ${readOnly ? 'checked' : ''}/> read-only</label>
  <label>fault <select name="fault">${FAULTS.map((f) => `<option value="${f}" ${f === fault ? 'selected' : ''}>${f || 'none'}</option>`).join('')}</select></label>
  <button>apply</button>
  <span style="opacity:.7">${['plan', 'usage', 'seats', 'add-ons', 'invoices', 'history'].map((p) => `<a style="color:#9cf;margin-left:6px" href="/t/acme/billing${p === 'plan' ? '' : `/${p}`}${window.location.search}">${p}</a>`).join('')}</span>`
bar.addEventListener('submit', (e) => {
  e.preventDefault()
  const next = new URLSearchParams()
  for (const [k, v] of new FormData(bar)) if (typeof v === 'string' && v !== '') next.set(k, v)
  window.location.search = next.toString()
})

if (!window.location.pathname.startsWith('/t/')) window.history.replaceState({}, '', `/t/acme/billing${window.location.search}`)
document.body.append(bar)
createRoot(document.getElementById('app')!).render(
  <platform.Wrapper>
    <App />
  </platform.Wrapper>,
)
