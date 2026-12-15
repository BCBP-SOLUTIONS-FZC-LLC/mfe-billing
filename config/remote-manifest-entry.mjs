// Writes dist/<target>/remote-manifest-entry.json after `rsbuild build`: this remote's entry for the
// owning deployment's /remotes/manifest.json, with the sha384 integrity of the exact remoteEntry.js built.
import { readFileSync, writeFileSync } from 'node:fs'
import { DOMAINS } from '@bcbp-solutions-fzc-llc/frontend-sdk/core'
import { integrityOf } from '@bcbp-solutions-fzc-llc/webpack-preset'

const target = process.env.BUILD_TARGET === 'operator' ? 'operator' : 'tenant'
const name = target === 'operator' ? 'billing-operator' : 'billing'
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const version = (process.env.BUILD_VERSION || pkg.version).replace(/^v/, '')
const entry = readFileSync(new URL(`../dist/${target}/remoteEntry.js`, import.meta.url))
// The spec says `commercial`, but the SDK registry (frontend-sdk/core DOMAINS) has no such domain: it has `billing`. COM-FE-Q20.
const ownerDomain = 'billing'
if (!DOMAINS.includes(ownerDomain)) throw new Error(`ownerDomain "${ownerDomain}" is not one of ${DOMAINS.join(', ')}`)
const manifest = { [name]: { entry: 'remoteEntry.js', version, ownerDomain, integrity: integrityOf(entry) } }
writeFileSync(new URL(`../dist/${target}/remote-manifest-entry.json`, import.meta.url), `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`remote-manifest-entry.json: ${name} ${version} ${manifest[name].integrity}`)
