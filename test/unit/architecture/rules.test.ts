// Rules the LLD (§1, §4, §12, §14) turns into tests: what the code may not contain, where each remote may call,
// and a message catalogue with no hard-coded words. These read the source tree, so a rule is enforced even
// where no behaviour test would notice (a stray console call, a card field, an operator route in the tenant).
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from '@rstest/core'

const SRC = join(__dirname, '../../../src')
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) && !e.name.endsWith('.d.ts') ? [join(dir, e.name)] : [],
  )
const all = walk(SRC)
  .map((file) => ({ file: relative(SRC, file), text: readFileSync(file, 'utf8') }))
  // The generated client types are a pinned copy of the Swagger files, not code written here.
  .filter((f) => !f.file.includes('/generated/'))
const area = (prefix: string) => all.filter((f) => f.file.startsWith(prefix))

/** Source with comments removed, so a rule is not tripped by a sentence that names what is forbidden. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')

describe('forbidden in both remotes (LLD §1, §12)', () => {
  const forbidden: [string, RegExp][] = [
    ['card data handling (a card package, the hosted payment script, a card field)', /@stripe\/|js\.stripe\.com|cc-number|card[-_ ]?number|cardnumber|\bcvc\b|\bcvv\b/i],
    ['an identity header (the gateway injects them; a browser must never send them)', /x-user-id|x-tenant-id|x-tenant-roles/i],
    ['a browser-forbidden route (/internal/ or /webhooks/)', /['"`]\/(?:v1\/)?(?:internal|webhooks)\//],
    ['raw browser storage', /\b(localStorage|sessionStorage)\b/],
    ['console output', /\bconsole\.(log|warn|error|info|debug)\b/],
    ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML/],
    ['innerHTML', /\.innerHTML\b/],
    ['eval', /\beval\s*\(|new Function\s*\(/],
    ['a token or credential read', /getAccessToken|access_token|Authorization/],
    ['document.write', /document\.write\s*\(/],
  ]
  it.each(forbidden)('contains no %s', (_name, pattern) => {
    const hits = all.filter((f) => pattern.test(code(f.text))).map((f) => f.file)
    expect(hits).toEqual([])
  })

  it('uses no runtime CSS-in-JS and no inline script', () => {
    const hits = all.filter((f) => /styled-components|@emotion|<script\b/.test(code(f.text))).map((f) => f.file)
    expect(hits).toEqual([])
  })

  it('never builds a URL from a user-controlled string without the hosted-URL allow-list', () => {
    // window.location.assign / href = ... are the redirect sinks; the only one is the hosted redirect helper.
    const sinks = all.filter((f) => /window\.location\s*(?:\.(?:assign|replace)\s*\(|\.href\s*=|\s*=[^=])/.test(code(f.text))).map((f) => f.file)
    expect(sinks).toEqual(['shared/lib/hostedRedirect.ts'])
  })
})

describe('the two remotes stay apart (LLD §4.3)', () => {
  it('tenant code never names an operator route, and operator code never names a tenant route', () => {
    const tenantHits = area('tenant/').filter((f) => /\/v1\/operator\b|billing-operator/.test(code(f.text))).map((f) => f.file)
    const operatorHits = area('operator/').filter((f) => /\/v1\/tenants\b/.test(code(f.text))).map((f) => f.file)
    expect(tenantHits).toEqual([])
    expect(operatorHits).toEqual([])
  })
  it('the operator remote reads no tenant session (an operator has none by design)', () => {
    const hits = area('operator/').filter((f) => /\b(useSessionContext|useReadOnly|useFeatureFlag|useRefreshSessionContext|useSwitchWorkspace)\b/.test(code(f.text))).map((f) => f.file)
    // TenantShell resolves the tenant being looked at from the URL, not from a session.
    expect(hits).toEqual([])
  })
  it('shared code names neither remote’s routes', () => {
    const hits = area('shared/').filter((f) => /\/v1\/(operator|tenants)\b/.test(code(f.text))).map((f) => f.file)
    expect(hits).toEqual([])
  })
})

describe('Frontend Architecture Constitution: what each layer may touch', () => {
  const layer = (name: string) => all.filter((f) => new RegExp(`^(tenant|operator|shared)/${name}/`).test(f.file))
  const importsOf = (text: string) => [...code(text).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!)
  const SDK_INFRA = /frontend-sdk\/(storage|metrics|tracing|logging|http|auth|config)$/

  it('presentation uses no browser storage, metrics, tracing, logging, http, auth or config SDK module (it asks a port)', () => {
    const hits = layer('presentation').flatMap((f) => importsOf(f.text).filter((i) => SDK_INFRA.test(i)).map((i) => `${f.file} -> ${i}`))
    expect(hits).toEqual([])
  })
  it('presentation reads no window location or history (the router gives the path and the query)', () => {
    const hits = layer('presentation').filter((f) => /\bwindow\.(location|history)\b/.test(code(f.text))).map((f) => f.file)
    expect(hits).toEqual([])
  })
  it('application and domain import neither React nor the platform SDK nor the router', () => {
    const hits = [...layer('application'), ...layer('domain')].flatMap((f) =>
      importsOf(f.text).filter((i) => /^(react|react-dom|react-router-dom|@tanstack\/|@bcbp-solutions-fzc-llc\/)/.test(i)).map((i) => `${f.file} -> ${i}`))
    expect(hits).toEqual([])
  })
  it('application and domain touch no browser API', () => {
    const hits = [...layer('application'), ...layer('domain')].filter((f) => /\b(window|document|navigator|localStorage|sessionStorage|performance)\./.test(code(f.text))).map((f) => f.file)
    expect(hits).toEqual([])
  })
  it('only the composition roots (each remote\'s App) wire the metrics and storage implementations', () => {
    const wires = all.filter((f) => !f.file.includes('/infrastructure/')).filter((f) => /infrastructure\/(telemetry|storage)\//.test(code(f.text).match(/from\s+['"][^'"]*infrastructure\/(?:telemetry|storage)\/[^'"]*['"]/)?.[0] ?? '')).map((f) => f.file)
    expect(wires.sort()).toEqual(['operator/App.tsx', 'tenant/App.tsx'])
  })
})

describe('the platform SDK is used, not reimplemented (platform-reactcommon)', () => {
  const offenders = (pattern: RegExp, allowed: string[] = []) => all.filter((f) => pattern.test(code(f.text)) && !allowed.includes(f.file)).map((f) => f.file)

  it('formats dates, numbers and money with frontend-sdk/i18n (formatDate, formatNumber, formatMoney), not Intl or toLocale*String', () => {
    // The one exception: the currency's minor-unit digits (a domain rule the SDK does not expose) ask Intl for a currency it does not list.
    expect(offenders(/new Intl\.|\.toLocale(Date|Time)?String\(|\.toLocaleUpperCase\(|\.toLocaleLowerCase\(/, ['shared/domain/money.ts'])).toEqual([])
  })
  it('uses the SDK formatters only through shared/presentation/format (one place for the minor-unit division)', () => {
    expect(offenders(/\b(formatDate|formatNumber|formatMoney)\b[^\n]*frontend-sdk\/i18n|frontend-sdk\/i18n[^\n]*\b(formatDate|formatNumber|formatMoney)\b/, ['shared/presentation/format.ts'])).toEqual([])
  })
  it('takes UI text from the SDK catalogue (useT), not a second i18n library or the browser language', () => {
    expect(offenders(/from ['"](i18next|react-i18next|react-intl|@formatjs\/[^'"]+)['"]/)).toEqual([])
    expect(offenders(/navigator\.languages?\b|document\.documentElement\.lang\b/)).toEqual([])
  })
  it('calls APIs through the SDK ApiClient, not fetch, XHR or another HTTP library', () => {
    expect(offenders(/\bfetch\(|XMLHttpRequest|from ['"](axios|ky|swr)['"]/)).toEqual([])
  })
  it('reads the permission, read-only state, session and sign-out from the SDK, not from a role table of its own', () => {
    expect(offenders(/\b(tenant_owner|tenant_admin|tender_admin)\b/)).toEqual([])
  })
  it('sends logs, metrics and traces through the SDK only: no console, no OpenTelemetry API, no beacons, no home-made error hooks', () => {
    expect(offenders(/\bconsole\.(log|info|warn|error|debug|trace)\b|from ['"]@opentelemetry\/|sendBeacon|window\.onerror|addEventListener\(['"](error|unhandledrejection)['"]|PerformanceObserver/)).toEqual([])
  })
  it('reaches the SDK logging, tracing and metrics subpaths only from shared/infrastructure/telemetry', () => {
    expect(offenders(/frontend-sdk\/(logging|tracing|metrics)/, ['shared/infrastructure/telemetry/metrics.ts'])).toEqual([])
  })
  it('does not rebuild what the SDK owns: online state, redirect safety for in-app paths, trusted types, HTML sanitising', () => {
    expect(offenders(/navigator\.onLine|addEventListener\(['"](online|offline)['"]|sanitizeHtml|trustedTypes|DOMPurify/)).toEqual([])
  })
})

describe('API templates', () => {
  const calls = (prefix: string) =>
    area(prefix)
      .filter((f) => /\/api\/(adapters|ops)\.ts$/.test(f.file))
      .flatMap((f) => [...f.text.matchAll(/\b(?:b|e|u|iam|http)\s*\.\s*(get|post|put|patch|delete)\s*(?:<[^>(]*>)?\(\s*[`'"]([^`'"]+)[`'"]/g)].map((m) => ({ file: f.file, method: m[1]!, template: m[2]! })))

  it('finds the adapters’ calls', () => {
    expect(calls('tenant/').length).toBeGreaterThanOrEqual(20)
    expect(calls('operator/').length).toBeGreaterThanOrEqual(40)
  })
  it('operator calls all start with /v1/operator or its const', () => {
    const bad = calls('operator/').filter((c) => !/^(\$\{OP\}|\$\{T\}|\/v1\/operator)/.test(c.template))
    expect(bad).toEqual([])
  })
  it('tenant calls all live under /v1/tenants/:id (the tenant is taken from the session, never from the URL a user types)', () => {
    const bad = calls('tenant/').filter((c) => !/^\/v1\/tenants\/:/.test(c.template) && !/^\/v1\/tenants\b/.test(c.template) && !/\$\{/.test(c.template))
    expect(bad.map((c) => `${c.method} ${c.template}`)).toEqual([])
  })
})

describe('message catalogue', () => {
  const catalogue = (path: string) => JSON.parse(readFileSync(join(SRC, path), 'utf8')) as Record<string, string>
  const tenant = catalogue('tenant/locales/en.json')
  const operator = { ...catalogue('operator/locales/en.json'), ...catalogue('operator/locales/tenantShared.json') }
  const common = catalogue('shared/infrastructure/configuration/locales/common.json')
  const keysOf = (files: { text: string }[]) => files.flatMap((f) => [...code(f.text).matchAll(/\bt\(\s*['"`]([A-Za-z][A-Za-z0-9_.]*)['"`]/g)].map((m) => m[1]!))
  // A key family built at run time: any template literal such as `status.${v}` or `errors.${code}`.
  const prefixesOf = (files: { text: string }[]) => files.flatMap((f) => [...code(f.text).matchAll(/`([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*\.)\$\{/g)].map((m) => m[1]!))
  // `label('status', v)` style helpers build `${prefix}.${v}`: the literal first argument is the family.
  const labelPrefixes = (files: { text: string }[]) => files.flatMap((f) => [...code(f.text).matchAll(/\blabel\(\s*'([A-Za-z][A-Za-z0-9_]*)'/g)].map((m) => `${m[1]}.`))
  const literals = (files: { text: string }[]) => new Set(files.flatMap((f) => [...code(f.text).matchAll(/['"`]([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_]+)+)(?:['"`]|\$\{)/g)].map((m) => m[1]!)))

  it.each([
    ['tenant', tenant, [...area('tenant/'), ...area('shared/')]],
    ['operator', operator, [...area('operator/'), ...area('shared/')]],
  ] as const)('has every static key the %s code asks for', (_n, cat, files) => {
    const known = { ...common, ...cat }
    const missing = [...new Set(keysOf(files))].filter((k) => !(k in known))
    expect(missing).toEqual([])
  })

  it.each([
    ['tenant', tenant, [...area('tenant/'), ...area('shared/'), ...area('operator/')]],
    ['operator', operator, [...area('operator/'), ...area('shared/')]],
  ] as const)('has no unused %s key', (_n, cat, files) => {
    const used = literals(files)
    const prefixes = [...prefixesOf(files), ...labelPrefixes(files)]
    // A key built at run time (`status.${v}`) is used when some code builds that prefix.
    const unused = Object.keys(cat).filter((k) => !used.has(k) && !prefixes.some((p) => k.startsWith(p)))
    expect(unused).toEqual([])
  })
})

describe('no hard-coded words in components (syntax tree)', () => {
  const textAttributes = new Set(['aria-label', 'title', 'placeholder', 'alt', 'aria-description'])
  const found: string[] = []
  for (const f of all.filter((x) => x.file.endsWith('.tsx'))) {
    const sf = ts.createSourceFile(f.file, f.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const visit = (node: ts.Node) => {
      if (ts.isJsxText(node) && /\p{L}/u.test(node.text)) found.push(`${f.file}: text "${node.text.trim()}"`)
      if (ts.isJsxAttribute(node) && textAttributes.has(node.name.getText()) && node.initializer && ts.isStringLiteral(node.initializer)) {
        found.push(`${f.file}: ${node.name.getText()}="${node.initializer.text}"`)
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  it('has none in JSX text or text attributes', () => {
    expect(found).toEqual([])
  })
})
