// Serves the production harness builds (dist/harness-tenant, dist/harness-operator; see build.mjs) for the browser
// suite and proxies /api/* to dev/mock-commercial, which this process starts as a child. Tenant routes (/t/...) get
// the tenant harness page, /operator/... the operator one; both fall back to harness.html for extension-less paths.
// A missing asset is a 404, never HTML. The mock keeps its state in memory, so GET /__test/reset restarts it
// (the tests call that before each test). GET /__test/state lists every /api request seen since the last reset.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer, request as httpRequest } from 'node:http'
import { createConnection } from 'node:net'
import { extname, join, normalize, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '../..')
const PORT = Number(process.env.PORT ?? 5313)
const MOCK_PORT = Number(process.env.MOCK_PORT ?? 5314)
const DIRS = { tenant: join(ROOT, 'dist/harness-tenant'), operator: join(ROOT, 'dist/harness-operator') }
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.map': 'application/json' }
const HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'cache-control': 'no-cache', 'x-frame-options': 'DENY' }

for (const d of Object.values(DIRS)) if (!existsSync(join(d, 'harness.html'))) throw new Error(`${d}/harness.html is missing: run node test/browser/build.mjs`)

let requests = []
let mock
const portOpen = () => new Promise((ok) => { const s = createConnection({ port: MOCK_PORT, host: '127.0.0.1' }, () => (s.destroy(), ok(true))); s.on('error', () => ok(false)) })
async function startMock() {
  mock = spawn(process.execPath, ['dev/mock-commercial/server.mjs'], { cwd: ROOT, env: { ...process.env, MOCK_PORT: String(MOCK_PORT), MOCK_FAULT: '' }, stdio: 'ignore' })
  for (let i = 0; i < 100 && !(await portOpen()); i++) await new Promise((r) => setTimeout(r, 50))
}
async function stopMock() {
  if (!mock) return
  const m = mock
  mock = undefined
  const exited = new Promise((r) => m.once('exit', r))
  m.kill()
  await exited
}
async function resetMock() { await stopMock(); requests = []; await startMock() }
process.on('exit', () => mock?.kill())
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(0))

const send = (res, status, headers, body) => res.writeHead(status, { ...HEADERS, ...headers }).end(body)
const fileIn = (dir, path) => {
  const f = normalize(join(dir, path))
  return f.startsWith(dir) && existsSync(f) && statSync(f).isFile() ? f : undefined
}

await startMock()
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  const path = decodeURIComponent(url.pathname)
  if (path === '/__test/state') return send(res, 200, { 'content-type': 'application/json' }, JSON.stringify({ requests }))
  if (path === '/__test/reset') { await resetMock(); return send(res, 204, {}) }
  if (path.startsWith('/api/')) {
    requests.push(`${req.method} ${path}`)
    const up = httpRequest({ host: '127.0.0.1', port: MOCK_PORT, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res) })
    up.on('error', () => send(res, 502, {}, ''))
    return void req.pipe(up)
  }
  const dir = path.startsWith('/operator') ? DIRS.operator : DIRS.tenant
  // assets: hashed file names, so one lookup across both builds is unambiguous
  const file = fileIn(dir, path) ?? fileIn(DIRS.tenant, path) ?? fileIn(DIRS.operator, path)
  if (extname(path)) {
    if (!file || path.endsWith('.html')) return send(res, 404, {}, '') // a missing asset is a 404, never harness.html
    return send(res, 200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }, readFileSync(file))
  }
  send(res, 200, { 'content-type': TYPES['.html'] }, readFileSync(join(dir, 'harness.html')))
}).listen(PORT, '127.0.0.1', () => console.log(`browser-suite server on http://127.0.0.1:${PORT} (mock on :${MOCK_PORT})`))
