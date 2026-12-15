#!/usr/bin/env node
// Fails the build when a remote outgrows its budget (gzip -9, as served compressed). Run after `npm run build`;
// `npm run budget` locally. Raise a limit on purpose, in the same pull request as the growth, with the reason
// in the CHANGELOG.
//
// Each remote is a container web-shell loads (remoteEntry.js and its chunks at the root of dist/<target>/).
// The shell downloads only those files, so each remote is budgeted on its own.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { gzipSync } from 'node:zlib'

const KB = 1024
/** Limits, about 20% over the sizes on 2026-12-14 (tenant: remoteEntry 5.8 KB, JS 62.0 KB, largest 30.4 KB, CSS 30.4 KB; operator: 5.7, 55.9, 30.4, 30.4). */
export const BUDGET = {
  /** remoteEntry.js: the container the shell fetches first, with its integrity. */
  remoteEntry: 8 * KB,
  /** Every JS file at the root of the remote (gzip). */
  remoteJs: { tenant: 75 * KB, operator: 68 * KB },
  /** Any single JS or CSS file (gzip). */
  largest: 37 * KB,
  /** Every CSS file (gzip): Tailwind and the daisyUI themes, shipped by each remote. */
  css: 37 * KB,
  /** Images on disk (already compressed formats): the remotes ship none. */
  images: 50 * KB,
}

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))
const gz = (f) => gzipSync(readFileSync(f), { level: 9 }).length
const kb = (n) => `${(n / KB).toFixed(1)} KB`
const limit = (key, target) => (typeof BUDGET[key] === 'object' ? BUDGET[key][target] : BUDGET[key])

let failed = false
for (const target of ['tenant', 'operator']) {
  const dist = join('dist', target)
  if (!existsSync(join(dist, 'remoteEntry.js'))) {
    console.log(`::error title=Bundle budget::${dist}/remoteEntry.js is missing; run npm run build first`)
    failed = true
    continue
  }
  const all = walk(dist)
  const rootJs = readdirSync(dist).filter((n) => n.endsWith('.js')).map((n) => join(dist, n))
  const code = all.filter((f) => /\.(js|css)$/.test(f)).map((f) => ({ f, size: gz(f) }))
  const largest = code.reduce((a, b) => (b.size > a.size ? b : a), { f: '-', size: 0 })
  const measured = {
    remoteEntry: gz(join(dist, 'remoteEntry.js')),
    remoteJs: rootJs.reduce((a, f) => a + gz(f), 0),
    largest: largest.size,
    css: code.filter((c) => c.f.endsWith('.css')).reduce((a, c) => a + c.size, 0),
    images: all.filter((f) => /\.(jpe?g|png|webp|avif|gif|svg)$/.test(f)).reduce((a, f) => a + statSync(f).size, 0),
  }
  for (const key of Object.keys(BUDGET)) {
    const max = limit(key, target)
    const over = measured[key] > max
    failed ||= over
    const note = key === 'largest' ? ` (${relative(dist, largest.f)})` : ''
    console.log(`${over ? '✗' : '✓'} ${target.padEnd(8)} ${key.padEnd(12)} ${kb(measured[key]).padStart(10)} / ${kb(max)}${note}`)
    if (over) console.log(`::error title=Bundle budget::${target} ${key} is ${kb(measured[key])}, over its ${kb(max)} budget${note}`)
  }
}
process.exit(failed ? 1 : 0)
