// The smoke suite's target. SMOKE_BASE_URL is required. SMOKE_TARGET is the remote under test, `tenant` (container
// `billing`) or `operator` (container `billing-operator`); each image carries one. SMOKE_MODE is `image` (the nginx
// image on its own) or `live` (a deployment behind CloudFront); by default a localhost URL is the image and anything
// else is live.
const raw = process.env['SMOKE_BASE_URL']
if (!raw) {
  throw new Error('smoke: set SMOKE_BASE_URL, e.g. SMOKE_BASE_URL=http://127.0.0.1:18080 after `docker run -p 127.0.0.1:18080:8080 <image>` (test/smoke/README.md)')
}
const baseUrl = new URL(raw).origin
const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(baseUrl).hostname)
const mode = process.env['SMOKE_MODE'] ?? (local ? 'image' : 'live')
if (mode !== 'image' && mode !== 'live') throw new Error(`smoke: SMOKE_MODE must be image or live, got ${mode}`)
const target = process.env['SMOKE_TARGET'] ?? 'tenant'
if (target !== 'tenant' && target !== 'operator') throw new Error(`smoke: SMOKE_TARGET must be tenant or operator, got ${target}`)

export const smokeenv = {
  baseUrl,
  mode: mode as 'image' | 'live',
  target: target as 'tenant' | 'operator',
  /** The remote's container name, as the shell's manifest names it. */
  name: target === 'operator' ? 'billing-operator' : 'billing',
  /** The routes the OTHER remote owns: this image must not contain them. */
  forbidden: target === 'operator' ? '/v1/tenants/' : '/v1/operator/',
}
