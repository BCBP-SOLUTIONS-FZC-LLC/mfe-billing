// The local mock backend (dev/mock-commercial) as a real HTTP server on a free port, for the e2e journeys: the
// real adapters, the SDK client, the router and the pages talk to it over fetch. Every `/api/...` request the page
// makes is sent to it and recorded with its method, path, query and headers (so a test can assert the
// Idempotency-Key a write carried, or that a remote never called the other one's routes).
import { spawn, type ChildProcess } from 'node:child_process'
import { request } from 'node:http'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { rs } from '@rstest/core'

export interface Recorded { readonly method: string; readonly path: string; readonly query: string; readonly headers: Readonly<Record<string, string>> }
export interface MockServer {
  readonly origin: string
  readonly requests: Recorded[]
  /** Requests matching `METHOD /path-regex`. */
  calls(re: RegExp): Recorded[]
  /** Sends `x-mock-fault: <name>` on every request from now on (the mock's fault switch), or clears it. */
  fault(name: string | undefined): void
  /** Resolves once no request is in flight (or after `timeoutMs`), so stopping the mock cannot fail a request the SDK would retry into the next test's mock. */
  idle(timeoutMs?: number): Promise<void>
  stop(): void
}

const freePort = () =>
  new Promise<number>((ok, fail) => {
    const s = createServer()
    s.once('error', fail)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => ok(port))
    })
  })

/** Starts the mock on a free port and waits until it listens. Nothing is stubbed: use `startMockServer` for a page test. */
export async function spawnMock(): Promise<{ origin: string; child: ChildProcess }> {
  const port = await freePort()
  const child: ChildProcess = spawn(process.execPath, [resolve(__dirname, '../../dev/mock-commercial/server.mjs')], {
    env: { ...process.env, MOCK_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise<void>((ok, fail) => {
    child.once('error', fail)
    child.once('exit', (c) => fail(new Error(`mock exited with ${c}`)))
    child.stdout!.on('data', (d: Buffer) => String(d).includes('mock-commercial on') && ok())
  })
  return { origin: `http://127.0.0.1:${port}`, child }
}

/**
 * Sends the request to the mock with node:http. The DOM shim's own fetch drops custom request headers (the fault
 * switch, Idempotency-Key), and a test of what the server received needs them, so it is not used here.
 */
async function forward(origin: string, url: URL, headers: Headers, init: RequestInit | undefined, req: Request | undefined): Promise<Response> {
  const method = (init?.method ?? req?.method ?? 'GET').toUpperCase()
  const raw = init?.body ?? (req && method !== 'GET' && method !== 'HEAD' ? await req.text() : undefined)
  const payload = raw === undefined || raw === null ? undefined : typeof raw === 'string' ? raw : String(raw)
  const signal = init?.signal ?? req?.signal
  return new Promise<Response>((ok, fail) => {
    const out = request(`${origin}${url.pathname}${url.search}`, { method, headers: Object.fromEntries(headers.entries()) }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => {
        const h: Record<string, string> = {}
        for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) h[k] = Array.isArray(v) ? v.join(', ') : v
        const noBody = [101, 204, 205, 304].includes(res.statusCode ?? 200)
        ok(new Response(noBody ? null : Buffer.concat(chunks).toString('utf8'), { status: res.statusCode ?? 200, headers: h }))
      })
    })
    out.on('error', fail)
    signal?.addEventListener('abort', () => { out.destroy(); fail(new DOMException('aborted', 'AbortError')) })
    if (payload !== undefined) out.write(payload)
    out.end()
  })
}

export async function startMockServer(): Promise<MockServer> {
  const { origin, child } = await spawnMock()
  const requests: Recorded[] = []
  let faultName: string | undefined
  let pending = 0
  rs.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : undefined
    const url = new URL(req?.url ?? String(input), 'http://localhost')
    const headers = new Headers(init?.headers ?? req?.headers)
    if (faultName) headers.set('x-mock-fault', faultName)
    requests.push({
      method: (init?.method ?? req?.method ?? 'GET').toUpperCase(),
      path: url.pathname,
      query: url.search,
      headers: Object.fromEntries([...headers.entries()].map(([k, v]) => [k.toLowerCase(), v])),
    })
    pending++
    return forward(origin, url, headers, init, req).finally(() => { pending-- })
  })
  return {
    origin,
    requests,
    calls: (re) => requests.filter((r) => re.test(`${r.method} ${r.path}`)),
    fault: (name) => { faultName = name },
    idle: async (timeoutMs = 5_000) => {
      const end = Date.now() + timeoutMs
      let quiet = 0
      while (quiet < 3 && Date.now() < end) {
        await new Promise((r) => setTimeout(r, 10))
        quiet = pending === 0 ? quiet + 1 : 0
      }
    },
    stop: () => { rs.unstubAllGlobals(); child.kill() },
  }
}
