// DEV ONLY (npm run dev:harness:operator): the `billing-operator` remote without a shell. It starts the SDK's test
// platform as a platform operator, mounts the real App at /operator/billing, and sends /api/* to dev/mock-commercial
// (operator.mjs: eight tenants in different states) through the dev server's proxy. Not part of `npm run build`.
//
// Query parameters (the toolbar sets them): manage=0 (read-only operator: no write controls).
import { createRoot } from 'react-dom/client'
import App from '../src/operator/App'
import { startPlatform } from '../test/fixtures/platform'

const params = new URLSearchParams(window.location.search)
const manage = params.get('manage') !== '0'

const platform = startPlatform({
  workspace: { realm: 'operators', trial: false, operator: true } as never,
  config: { auth: { operatorRealm: 'operators' } } as never,
  permissions: manage ? ['read:platform', 'manage:platform'] : ['read:platform'],
  user: { id: 'op-ada', email: 'ada.lovelace@example.com', displayName: 'Ada Lovelace' } as never,
})

const TENANTS = [
  ['acme', '11111111-1111-4111-8111-111111111111'],
  ['globex (trial, no account)', '22222222-2222-4222-8222-222222222222'],
  ['initech', '33333333-3333-4333-8333-333333333333'],
  ['umbrella (past due)', '44444444-4444-4444-8444-444444444444'],
  ['hooli (trial)', '55555555-5555-4555-8555-555555555555'],
  ['stark', '66666666-6666-4666-8666-666666666666'],
  ['wayne (cancelled)', '77777777-7777-4777-8777-777777777777'],
  ['soylent (manual)', '88888888-8888-4888-8888-888888888888'],
] as const
const PAGES = ['shortfalls', 'reconciliation', 'price-book', 'certifications', 'reports'] as const

const bar = document.createElement('div')
bar.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:9999;max-width:90vw;display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:6px 10px;font:12px system-ui;background:#111;color:#fff;border-radius:8px'
const link = (href: string, text: string) => `<a style="color:#9cf" href="${href}">${text}</a>`
bar.innerHTML = `<strong>operator harness</strong>
  <label>tenant <select id="t">${TENANTS.map(([n, id]) => `<option value="${id}|${n.split(' ')[0]}">${n}</option>`).join('')}</select></label>
  <span>${['subscription', 'invoices', 'entitlements', 'add-ons', 'usage'].map((p) => `<a data-tab="${p}" style="color:#9cf;margin-right:6px" href="#">${p}</a>`).join('')}</span>
  <span>${PAGES.map((p) => link(`/operator/billing/${p}${window.location.search}`, p)).join(' · ')}</span>
  <span>${link(manage ? '?manage=0' : '?', manage ? 'read-only' : 'manage')}</span>`
bar.addEventListener('click', (e) => {
  const tab = (e.target as HTMLElement).dataset['tab']
  if (!tab) return
  e.preventDefault()
  const [id, slug] = (bar.querySelector('#t') as HTMLSelectElement).value.split('|')
  window.location.assign(`/operator/billing/tenants/${id}/${tab}?slug=${slug}${manage ? '' : '&manage=0'}`)
})

if (!window.location.pathname.startsWith('/operator/')) window.history.replaceState({}, '', `/operator/billing/tenants/${TENANTS[0][1]}/subscription?slug=acme`)
document.body.append(bar)
createRoot(document.getElementById('app')!).render(
  <platform.Wrapper>
    <App />
  </platform.Wrapper>,
)
