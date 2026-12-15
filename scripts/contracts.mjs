#!/usr/bin/env node
// `contracts:check` compares the pinned Swagger files with the service repositories' current copies
// (paths from CONTRACT_SOURCES, e.g. "billing=../commercial-billing-service/docs/swagger/swagger.json,…");
// `contracts:pin` copies them in. Without CONTRACT_SOURCES, check only verifies the pins exist and parse.
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
const mode = process.argv[2]
const dirs = ['billing', 'entitlements', 'usage-metering']
const sources = Object.fromEntries((process.env.CONTRACT_SOURCES ?? '').split(',').filter(Boolean).map((p) => p.split('=')))
let bad = 0
for (const d of dirs) {
  const pin = new URL(`../contracts/${d}/swagger.json`, import.meta.url)
  if (!existsSync(pin)) { console.error(`missing pin: contracts/${d}/swagger.json`); bad++; continue }
  try { JSON.parse(readFileSync(pin, 'utf8')) } catch { console.error(`contracts/${d}/swagger.json is not JSON`); bad++; continue }
  const src = sources[d]
  if (!src) continue
  if (mode === 'pin') { copyFileSync(src, pin); console.log(`pinned ${d}`) }
  else if (readFileSync(src, 'utf8') !== readFileSync(pin, 'utf8')) { console.error(`contracts/${d} differs from ${src} (run contracts:pin, then gen:api)`); bad++ }
}
process.exit(bad ? 1 : 0)
