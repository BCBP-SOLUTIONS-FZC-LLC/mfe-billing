#!/usr/bin/env node
// Generates dev/gateway/envoy.yaml, the local stand-in for the Commercial gateway (docker-compose profile `services`),
// from the pinned Swagger files, so a route cannot drift from the contract: `node scripts/gen-gateway-config.mjs` writes it,
// `... check` fails when the file is stale (CI runs it; test/contract/gateway-config.test.ts reads it too).
//
// What the gateway does, and does not do (the rules are the services' own: usage_handler.go pathTenant / operatorTenant /
// operatorPlatform in commercial-usage-metering-service, middleware.go in commercial-entitlements-service):
//  - routes each browser-facing operation to the service that owns it (Billing, Entitlements, Usage & Metering);
//  - ALWAYS discards x-tenant-id, x-user-id and x-tenant-roles from the client, then sets them by route class:
//      tenant            /api/v1/tenants/{id}/...            x-tenant-id = the path's {id}; roles GATEWAY_TENANT_ROLES
//      operator, tenant  /api/v1/operator/tenants/{id}/...   x-tenant-id = the path's {id}; roles GATEWAY_OPERATOR_ROLES
//      operator, platform /api/v1/operator/...               x-tenant-id = the nil UUID;    roles GATEWAY_OPERATOR_ROLES
//    x-user-id is GATEWAY_USER_ID everywhere (a UUID). The services require x-tenant-id to equal the path tenant, and the
//    nil UUID on platform routes, and platform_operator in the comma-joined roles on operator routes.
//  - answers 404 for /internal/ and /webhooks/ routes and for anything the contracts do not list.
// It validates no token and takes the tenant from the PATH: a development aid, not a security boundary. A real gateway
// takes the tenant from the token. There is no operator gateway yet (mfe-operator's compose: "OP-G2 does not exist"), so the
// operator identity here is a stand-in.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(root, 'dev/gateway/envoy.yaml')
const SERVICES = [
  { dir: 'billing', cluster: 'billing', host: 'billing' },
  { dir: 'entitlements', cluster: 'entitlements', host: 'entitlements' },
  { dir: 'usage-metering', cluster: 'usage_metering', host: 'usage-metering' },
  // IAM org-membership: not a pinned contract here, only the three reads this app makes (EXTRA below).
  { dir: undefined, cluster: 'org_membership', host: 'org-membership' },
]
const METHODS = ['get', 'post', 'put', 'patch', 'delete']
/**
 * The IAM reads the screens make (P-1 tenant, P-27 seat usage, O-8 operator tenant directory), taken from iam-org-membership's
 * docs/swagger/swagger.json (basePath /api/v1: GET /tenants/{id}, GET /tenants/{id}/seat-usage, GET /operator/tenants) as
 * of main on 2026-12-14. Their response shapes were compared with the mappers by hand; they are not pinned or generated.
 */
const EXTRA = [
  ['/api/v1/tenants/{id}', 'org_membership'],
  ['/api/v1/tenants/{id}/seat-usage', 'org_membership'],
  ['/api/v1/operator/tenants', 'org_membership'],
]

/** path template → owning cluster, for every browser-facing operation. */
export function routes() {
  const owner = new Map()
  for (const s of SERVICES.filter((x) => x.dir)) {
    const sw = JSON.parse(readFileSync(join(root, 'contracts', s.dir, 'swagger.json'), 'utf8'))
    const base = sw.basePath && sw.basePath !== '/' ? sw.basePath : ''
    for (const [p, item] of Object.entries(sw.paths)) {
      if (!METHODS.some((m) => item[m])) continue
      const full = base + p
      if (/\/internal\/|\/webhooks?\//.test(full)) continue
      if (owner.has(full) && owner.get(full) !== s.cluster) throw new Error(`gateway: ${full} is owned by two services`)
      owner.set(full, s.cluster)
    }
  }
  for (const [p, cluster] of EXTRA) {
    if (owner.has(p)) throw new Error(`gateway: ${p} is owned by two services`)
    owner.set(p, cluster)
  }
  return [...owner.entries()].sort(([a], [b]) => a.localeCompare(b))
}

const regex = (template) => '^' + template.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[^}]+\}/g, '[^/]+') + '$'
export const NIL_TENANT = '00000000-0000-0000-0000-000000000000'
/** The route class of a template: decides which identity the gateway sets. */
export function classOf(template) {
  if (/^\/api\/v1\/tenants\/\{/.test(template)) return 'tenant'
  if (/^\/api\/v1\/operator\/tenants\/\{/.test(template)) return 'operator_tenant'
  if (/^\/api\/v1\/operator\//.test(template)) return 'operator_platform'
  throw new Error(`gateway: ${template} is in no route class`)
}
const header = (key, value) => `                            - header: { key: ${key}, value: "${value}" }\n                              append_action: OVERWRITE_IF_EXISTS_OR_ADD`
const IDENTITY_HEADERS = {
  tenant: [['x-user-id', '%ENVIRONMENT(GATEWAY_USER_ID)%'], ['x-tenant-roles', '%ENVIRONMENT(GATEWAY_TENANT_ROLES)%']],
  operator_tenant: [['x-user-id', '%ENVIRONMENT(GATEWAY_USER_ID)%'], ['x-tenant-roles', '%ENVIRONMENT(GATEWAY_OPERATOR_ROLES)%']],
  operator_platform: [['x-tenant-id', NIL_TENANT], ['x-user-id', '%ENVIRONMENT(GATEWAY_USER_ID)%'], ['x-tenant-roles', '%ENVIRONMENT(GATEWAY_OPERATOR_ROLES)%']],
}

export function render() {
  const lines = []
  const out = (s = '') => lines.push(s)
  out('# GENERATED by scripts/gen-gateway-config.mjs from contracts/*/swagger.json: do not edit. See that file for what this gateway does and does not do.')
  out('static_resources:')
  out('  listeners:')
  out('    - name: gateway')
  out('      address: { socket_address: { address: 0.0.0.0, port_value: 8088 } }')
  out('      filter_chains:')
  out('        - filters:')
  out('            - name: envoy.filters.network.http_connection_manager')
  out('              typed_config:')
  out('                "@type": type.googleapis.com/envoy.extensions.filters.network.http_connection_manager.v3.HttpConnectionManager')
  out('                stat_prefix: gateway')
  out('                # A request with a malformed path, or with a path that escapes with %2F, is refused before routing.')
  out('                normalize_path: true')
  out('                merge_slashes: true')
  out('                path_with_escaped_slashes_action: REJECT_REQUEST')
  out('                http_filters:')
  out('                  # Discards the three identity headers from the client, then binds x-tenant-id to the path tenant.')
  out('                  - name: envoy.filters.http.lua')
  out('                    typed_config:')
  out('                      "@type": type.googleapis.com/envoy.extensions.filters.http.lua.v3.Lua')
  out('                      default_source_code:')
  out('                        inline_string: |')
  out('                          function envoy_on_request(handle)')
  out('                            local h = handle:headers()')
  out('                            h:remove("x-tenant-id")')
  out('                            h:remove("x-user-id")')
  out('                            h:remove("x-tenant-roles")')
  out('                            local path = h:get(":path") or ""')
  out('                            local id = path:match("^/api/v1/tenants/([^/?]+)") or path:match("^/api/v1/operator/tenants/([^/?]+)")')
  out('                            if id then h:add("x-tenant-id", id) end')
  out('                          end')
  out('                  - name: envoy.filters.http.router')
  out('                    typed_config: { "@type": type.googleapis.com/envoy.extensions.filters.http.router.v3.Router }')
  out('                route_config:')
  out('                  name: commercial')
  out('                  virtual_hosts:')
  out('                    - name: commercial')
  out("                      domains: ['*']")
  out('                      routes:')
  const block = (match) => {
    out('                        - match: ' + match)
    out('                          direct_response:')
    out('                            status: 404')
    out("                            body: { inline_string: '{\"type\":\"about:blank\",\"title\":\"NOT_FOUND\",\"status\":404,\"errorCode\":\"ROUTE_NOT_FOUND\"}' }")
    out("                          response_headers_to_add: [{ header: { key: content-type, value: application/problem+json } }]")
  }
  // Never exposed to a browser, whatever a service lists: service-to-service and provider-to-service routes.
  block('{ safe_regex: { regex: "^(/api/v1)?/(internal|webhooks?)(/.*)?$" } }')
  for (const [template, cluster] of routes()) {
    out(`                        - match: { safe_regex: { regex: "${regex(template)}" } }`)
    out(`                          route: { cluster: ${cluster}, timeout: 30s }`)
    out('                          request_headers_to_add:')
    for (const [k, v] of IDENTITY_HEADERS[classOf(template)]) out(header(k, v))
  }
  block('{ prefix: "/" }')
  out('  clusters:')
  for (const s of SERVICES) {
    out(`    - name: ${s.cluster}`)
    out('      type: STRICT_DNS')
    out('      connect_timeout: 2s')
    out('      load_assignment:')
    out(`        cluster_name: ${s.cluster}`)
    out(`        endpoints: [{ lb_endpoints: [{ endpoint: { address: { socket_address: { address: ${s.host}, port_value: 8080 } } } }] }]`)
  }
  out('admin:')
  out('  address: { socket_address: { address: 127.0.0.1, port_value: 9901 } }')
  return lines.join('\n') + '\n'
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const want = render()
  if (process.argv[2] === 'check') {
    let have = ''
    try { have = readFileSync(OUT, 'utf8') } catch { /* missing */ }
    if (have !== want) { console.error('gateway: dev/gateway/envoy.yaml is stale; run `node scripts/gen-gateway-config.mjs`'); process.exit(1) }
    console.log(`gateway config current (${routes().length} routes)`)
  } else {
    writeFileSync(OUT, want)
    console.log(`wrote ${OUT} (${routes().length} routes)`)
  }
}
