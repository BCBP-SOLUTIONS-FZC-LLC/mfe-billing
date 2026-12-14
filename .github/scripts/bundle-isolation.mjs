#!/usr/bin/env node
// The tenant origin must never serve operator code, and the operator bundle must never call tenant
// routes (LLD §4.3). Run after both builds. Scans emitted JS for strings that only the other build may contain.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const walk = (d) => (existsSync(d) ? readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)])) : [])
const js = (dir) => walk(dir).filter((f) => f.endsWith('.js'))
const RULES = [
  { dir: 'dist/tenant', forbid: ['/v1/operator/', 'billing-operator', 'operator/billing'], label: 'tenant bundle' },
  { dir: 'dist/operator', forbid: ['/v1/tenants/', 'useSessionContext', '/seat-usage'], label: 'operator bundle' },
]
// Both builds must never contain a browser-forbidden route or a card-handling package.
const NEVER = ['/internal/', '/webhooks/', 'js.stripe.com', '@stripe/']
let bad = 0
for (const r of RULES) {
  const files = js(r.dir)
  if (files.length === 0) { console.error(`${r.label}: no JS found in ${r.dir} (build first)`); bad++; continue }
  for (const f of files) {
    const text = readFileSync(f, 'utf8')
    for (const s of [...r.forbid, ...NEVER]) if (text.includes(s)) { console.error(`${r.label}: ${f} contains forbidden "${s}"`); bad++ }
  }
}
if (bad) process.exit(1)
console.log('bundle isolation: ok')
