// Smoke tests of a served remote (modelled on mfe-operator's test/smoke): the container web-shell loads
// (remoteEntry.js, its integrity and the manifest entry the shell loads it by), the hashed chunks, the 404 rules and
// the security headers. GET only, against SMOKE_BASE_URL (test/smoke/README.md):
// - image: one nginx image on its own (.github/scripts/smoke-tests.sh). nginx's exact behaviour is checked: 404 for
//   missing files, Cache-Control and CORS per location, no source maps.
// - live: a deployment behind CloudFront. The platform's security headers are checked too; the gateway answers /api,
//   so only "never an HTML page" is asserted there.
// A remote has no page of its own: nothing here may be answered with an index.html.
import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, it } from '@rstest/core'
import { smokeenv } from './env'

const { baseUrl, mode, target, name, forbidden } = smokeenv
const image = mode === 'image'
const OWNER_DOMAIN = 'billing'

interface Fetched {
  url: string
  status: number
  headers: Headers
  body: Buffer
  text: string
}

/** GET `path` (resolved against `from`, default the base URL); never follows redirects. */
async function get(path: string, from: string = baseUrl, headers?: Record<string, string>): Promise<Fetched> {
  const url = new URL(path, from).href
  let res: Response
  try {
    res = await fetch(url, { method: 'GET', redirect: 'manual', ...(headers ? { headers } : {}), signal: AbortSignal.timeout(20_000) })
  } catch (cause) {
    throw new Error(`GET ${url} failed: ${String((cause as Error)?.cause ?? cause)}`, { cause })
  }
  const body = Buffer.from(await res.arrayBuffer())
  return { url, status: res.status, headers: res.headers, body, text: body.toString('utf8') }
}

const where = (r: Fetched, what = '') => `GET ${r.url}${what ? `: ${what}` : ''}`
const contentType = (r: Fetched) => r.headers.get('content-type') ?? ''
const cacheControl = (r: Fetched) => r.headers.get('cache-control') ?? ''
const JS = /^(text|application)\/(javascript|ecmascript|x-javascript)\b/i
// The app's own root element: nginx's plain 404 page is HTML too, but is never the app.
const APP_ROOT = /<div id=["']?app\b|<script\b[^>]*\bsrc=/i
const sha384 = (body: Buffer) => `sha384-${createHash('sha384').update(body).digest('base64')}`
const expectNoCache = (r: Fetched) => expect(cacheControl(r), where(r, 'Cache-Control')).toMatch(/\bno-(cache|store)\b/)

function json(r: Fetched): unknown {
  try {
    return JSON.parse(r.text) as unknown
  } catch {
    throw new Error(`${where(r)} is not JSON: ${r.text.slice(0, 200)}`)
  }
}

const entry = () => get('/remoteEntry.js')
/** The hashed chunk files remoteEntry.js loads: it holds a chunk-id → content-hash map (`237:"e03c0f0e44918ae4"`) and builds `<id>.<hash>.js`. */
const chunkNames = (text: string) => [...new Set([...text.matchAll(/\b(\d{1,5}):"([0-9a-f]{16})"/g)].map((m) => `${m[1]}.${m[2]}.js`))]

beforeAll(async () => {
  const r = await get('/remoteEntry.js').catch((e: unknown) => {
    throw new Error(`smoke: nothing answers at ${baseUrl} (${String(e)}). See test/smoke/README.md.`)
  })
  expect(r.status, where(r)).toBe(200)
})

describe(`mfe-billing smoke: ${target} remote (${mode}, ${baseUrl})`, () => {
  describe('the remote container', () => {
    it(`remoteEntry.js defines the container web-shell loads (${name}), revalidates, and is readable cross-origin`, async () => {
      const r = await entry()
      expect(r.status, where(r)).toBe(200)
      expect(contentType(r), where(r, 'Content-Type')).toMatch(JS)
      expectNoCache(r)
      // The container global is `__platform_mfe_<name>`, a plain script (an ES module would not load).
      expect(r.text.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ''), where(r, `var __platform_mfe_`)).toMatch(/^\s*var __platform_mfe_/)
      // The shell loads it crossorigin="anonymous" with an integrity: it needs CORS, not credentials.
      expect(r.headers.get('access-control-allow-origin'), where(r, 'Access-Control-Allow-Origin')).toBe('*')
      if (image) expect(r.headers.get('cross-origin-resource-policy'), where(r, 'Cross-Origin-Resource-Policy')).toBe('cross-origin')
    })

    it('exposes ./App and takes React and the SDK from the shell (no bundled copy)', async () => {
      const r = await entry()
      expect(r.text, where(r, '"./App" exposed')).toContain('"./App"')
      expect(r.text, where(r, 'shared SDK')).toContain('@bcbp-solutions-fzc-llc/frontend-sdk')
      expect(r.text, where(r, 'SDK source bundled')).not.toContain('createApiClient=function')
    })

    it('answers a CORS request for remoteEntry.js (the shell loads it from another origin in dev)', async () => {
      const r = await get('/remoteEntry.js', baseUrl, { origin: 'https://shell.example.com' })
      expect(r.headers.get('access-control-allow-origin'), where(r, 'Access-Control-Allow-Origin')).toBe('*')
    })

    it.skipIf(!image)('the manifest entry the build wrote carries the integrity of the remoteEntry.js served here', async () => {
      const r = await entry()
      const e = await get('/remote-manifest-entry.json')
      expect(e.status, where(e)).toBe(200)
      const m = json(e) as Record<string, { entry?: string; version?: string; ownerDomain?: string; integrity?: string }>
      expect(Object.keys(m), where(e, 'the one remote')).toEqual([name])
      const x = m[name]!
      expect(x.ownerDomain, where(e, 'ownerDomain')).toBe(OWNER_DOMAIN)
      expect(x.entry, where(e, 'entry')).toBe('remoteEntry.js')
      // A release's tag (1.2.3), or a CI build's commit SHA or `dev`: the version names the deploy path, so it must be URL-safe.
      expect(x.version, where(e, 'version')).toMatch(/^[0-9A-Za-z][0-9A-Za-z._+-]*$/)
      expect(x.integrity, where(e, `integrity of ${r.url}`)).toBe(sha384(r.body))
      expectNoCache(e)
    })

    it('every chunk the remote loads is same-origin JavaScript, cross-origin readable and immutable, with no source map beside it', async () => {
      const r = await entry()
      const chunks = chunkNames(r.text)
      expect(chunks.length, where(r, 'hashed chunks named')).toBeGreaterThan(0)
      for (const chunk of chunks.slice(0, 20)) {
        const c = await get(chunk, r.url)
        expect(new URL(c.url).origin, where(c, 'same origin')).toBe(new URL(baseUrl).origin)
        expect(c.status, where(c)).toBe(200)
        expect(contentType(c), where(c, 'Content-Type')).toMatch(JS)
        expect(cacheControl(c), where(c, 'Cache-Control')).toMatch(/\bimmutable\b/)
        expect(c.headers.get('access-control-allow-origin'), where(c, 'Access-Control-Allow-Origin')).toBe('*')
        const map = await get(`${chunk}.map`, r.url)
        expect(map.status, where(map)).toBeGreaterThanOrEqual(400)
      }
    })

    it('the bundle holds none of the other remote’s routes (tenant never names /v1/operator/, operator never /v1/tenants/)', async () => {
      const r = await entry()
      const files = [r, ...(await Promise.all(chunkNames(r.text).map((c) => get(c, r.url))))]
      expect(files.filter((f) => f.text.includes(forbidden)).map((f) => f.url)).toEqual([])
    })
  })

  describe('missing things are errors, never an HTML page', () => {
    it.each(['/', '/billing', '/t/acme/billing', '/operator/billing/shortfalls', '/missing.0123456789abcdef.js', '/assets/missing.0123456789abcdef.js', '/image/missing.png', '/api/does-not-exist'])(
      'GET %s is not an app page',
      async (path) => {
        const r = await get(path)
        expect(r.status, where(r)).toBeGreaterThanOrEqual(400)
        expect(r.text, where(r)).not.toMatch(APP_ROOT)
        if (image) expect(r.status, where(r)).toBe(404)
      },
    )

    it.skipIf(!image).each(['/otel/v1/traces', '/csp-report', '/config/missing.json', '/remotes/billing/remoteEntry.js'])('the image never answers %s with a page', async (path) => {
      const r = await get(path)
      expect(r.status, where(r)).toBe(404)
      expect(r.text, where(r)).not.toMatch(APP_ROOT)
    })

    it.skipIf(!image).each(['/.git/config', '/.env', '/t/acme/.hidden'])('GET %s is 404', async (path) => {
      const r = await get(path)
      expect(r.status, where(r)).toBe(404)
      expect(r.text, where(r)).not.toMatch(APP_ROOT)
    })
  })

  describe('the image', () => {
    it.skipIf(!image).each(['/remoteEntry.js', '/remote-manifest-entry.json', '/assets/missing.js', '/nope'])(
      'GET %s carries the baseline security headers and no server version',
      async (path) => {
        const r = await get(path)
        expect(r.headers.get('x-content-type-options'), where(r, 'X-Content-Type-Options')).toBe('nosniff')
        expect(r.headers.get('referrer-policy'), where(r, 'Referrer-Policy')).toBe('strict-origin-when-cross-origin')
        expect(r.headers.get('server') ?? '', where(r, 'Server')).not.toMatch(/\d/)
      },
    )

    it.skipIf(!image)('compresses scripts for clients that accept gzip', async () => {
      const r0 = await entry()
      const src = chunkNames(r0.text)[0]!
      const r = await fetch(new URL(src, baseUrl), { headers: { 'accept-encoding': 'gzip' } })
      expect(r.headers.get('content-encoding'), `GET ${src}: Content-Encoding`).toBe('gzip')
      expect(r.headers.get('vary') ?? '', `GET ${src}: Vary`).toMatch(/accept-encoding/i)
    })

    it.skipIf(!image)('answers /healthz with ok', async () => {
      const r = await get('/healthz')
      expect(r.status, where(r)).toBe(200)
      expect(r.text.trim(), where(r)).toBe('ok')
    })
  })

  describe('a deployment', () => {
    it.skipIf(image).each(['/remoteEntry.js', '/remote-manifest-entry.json'])('GET %s carries the platform security headers', async (path) => {
      const r = await get(path)
      expect(r.headers.get('x-content-type-options'), where(r, 'X-Content-Type-Options')).toBe('nosniff')
      expect(Number(/max-age=(\d+)/i.exec(r.headers.get('strict-transport-security') ?? '')?.[1] ?? 0), where(r, 'HSTS')).toBeGreaterThanOrEqual(31_536_000)
    })
  })
})
