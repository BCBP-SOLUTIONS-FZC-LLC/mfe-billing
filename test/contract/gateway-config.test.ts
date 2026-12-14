// The local gateway (dev/gateway/envoy.yaml) against the pinned Swagger files: it is generated, so it must be current, and
// each browser-facing operation must reach exactly the service that owns it while no /internal/ or /webhooks/ route is reachable.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@rstest/core'
// @ts-expect-error plain .mjs script without types
import { classOf, render, routes } from '../../scripts/gen-gateway-config.mjs'

const yaml = readFileSync(join(__dirname, '../../dev/gateway/envoy.yaml'), 'utf8')
const table = [...yaml.matchAll(/safe_regex: \{ regex: "([^"]+)" \} \}\n\s+route: \{ cluster: (\w+)/g)].map((m) => ({ re: new RegExp(m[1]!), cluster: m[2]! }))
const ID = '11111111-1111-4111-8111-111111111111'
const regexOf = (t: string) => '^' + t.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[^}]+\}/g, '[^/]+') + '$'
// A literal path can also match a `{param}` sibling of the same service (drawdowns / {addon_id}); two services never may.
const hit = (path: string) => [...new Set(table.filter((r) => r.re.test(path)).map((r) => r.cluster))]

describe('gateway config', () => {
  it('is the file the generator would write (run `npm run gateway:gen`)', () => {
    expect(yaml).toBe(render())
  })
  it('routes every browser-facing path to its owning service only', () => {
    const list = routes() as [string, string][]
    expect(list.length).toBeGreaterThan(50)
    for (const [template, cluster] of list) expect(hit(template.replace(/\{[^}]+\}/g, ID)), template).toEqual([cluster])
  })
  it.each([
    [`/api/v1/tenants/${ID}`, 'org_membership'],
    [`/api/v1/tenants/${ID}/seat-usage`, 'org_membership'],
    ['/api/v1/operator/tenants', 'org_membership'],
  ])('the IAM read %s goes to org-membership', (path, cluster) => expect(hit(path)).toEqual([cluster]))
  it.each(['/api/v1/internal/tenants/x/entitlements', '/internal/subscriptions/authorize-and-charge', '/api/v1/webhooks/stripe', '/api/v1/webhook/stripe', '/api/v1/nope'])(
    '%s reaches no service',
    (path) => expect(hit(path)).toEqual([]),
  )
  it('discards the client’s identity headers first, binds the tenant to the path, and only ever overwrites (never appends)', () => {
    for (const h of ['x-tenant-id', 'x-user-id', 'x-tenant-roles']) expect(yaml).toContain(`h:remove("${h}")`)
    expect(yaml).toContain('h:add("x-tenant-id", id)')
    expect(yaml).not.toMatch(/append_action: (APPEND_IF_EXISTS_OR_ADD|ADD_IF_ABSENT)/)
  })
  it.each([
    ['tenant', false],
    ['operator_tenant', false],
    ['operator_platform', true],
  ] as const)('route class %s sets the roles the services check and the nil tenant only where they require it', (cls, nil) => {
    const list = (routes() as [string, string][]).filter(([t]) => classOf(t) === cls)
    expect(list.length).toBeGreaterThan(5)
    const block = (t: string) => yaml.slice(yaml.indexOf(`regex: "${regexOf(t)}"`), yaml.indexOf('- match', yaml.indexOf(`regex: "${regexOf(t)}"`)))
    for (const [t] of list) {
      const b = block(t)
      expect(b, t).toContain(cls === 'tenant' ? 'GATEWAY_TENANT_ROLES' : 'GATEWAY_OPERATOR_ROLES')
      expect(b.includes('00000000-0000-0000-0000-000000000000'), t).toBe(nil)
      expect(b, t).toContain('GATEWAY_USER_ID')
    }
  })
  it('names the three route classes the services distinguish, and refuses a path in none', () => {
    expect(() => classOf('/api/v1/other/{id}')).toThrow(/no route class/)
  })
  it('refuses an escaped slash in a path before routing', () => {
    expect(yaml).toMatch(/path_with_escaped_slashes_action: REJECT_REQUEST/)
  })
})
