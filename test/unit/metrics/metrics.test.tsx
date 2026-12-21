// CI validation of mfe-billing's metrics against the Enterprise Platform Observability Standard
// (docs/observability/metrics.md): namespace, suffixes, required and prohibited labels, label
// vocabularies, SDK and registry compliance, and the inventory page. Then what the code records.
import { describe, expect, it, afterEach } from '@rstest/core'
import { renderMetricInventory } from '@bcbp-solutions-fzc-llc/frontend-sdk/testing'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { ActionDialog } from '../../../src/operator/presentation/components/ActionDialog'
import { makeHttp } from '../../../src/shared/infrastructure/api/scope'
import { ApiFailure } from '../../../src/shared/domain/errors'
import { NsProvider } from '../../../src/shared/lib/i18n'
import { setTelemetry } from '../../../src/shared/application/telemetry'
import { OPERATOR_ACTIONS } from '../../../src/operator/application/telemetry'
import { metricName, metricPrefix, type Definition, type Mfe } from '../../../src/shared/infrastructure/telemetry/metrics'
import { TENANT_METRICS, metricsTelemetry as tenantMetrics, tenantRecorder } from '../../../src/tenant/infrastructure/telemetry/metrics'
import { OPERATOR_METRICS, metricsTelemetry as operatorMetrics, operatorRecorder } from '../../../src/operator/infrastructure/telemetry/metrics'
import { platformNow, startPlatform } from '../../fixtures/platform'
import { bare, inShell, series } from '../../fixtures/metrics'

const ROOT = join(__dirname, '../../..')
type Registry = {
  constLabels: string[]
  prohibitedLabels: string[]
  prohibitedLabelSuffixes: string[]
  exemptPrefixes: string[]
  labels: Record<string, { values?: string[] }>
  metrics: { name: string }[] | Record<string, unknown>
  legacyNames: string[]
}
const registry = JSON.parse(readFileSync(join(ROOT, 'node_modules/@bcbp-solutions-fzc-llc/frontend-sdk/contracts/metric-registry.json'), 'utf8')) as Registry
const registryNames = new Set(Array.isArray(registry.metrics) ? registry.metrics.map((m) => m.name) : Object.keys(registry.metrics))
/** Every (remote, metric) pair that exists: each remote has its own set, so a metric one owns has no name in the other. */
const SETS: readonly (readonly [Mfe, Record<string, Definition>])[] = [['billing', TENANT_METRICS], ['billing-operator', OPERATOR_METRICS]]
const PAIRS = SETS.flatMap(([mfe, set]) => Object.entries(set).map(([key, def]) => ({ mfe, key, def, name: metricName(def, mfe) })))

afterEach(() => setTelemetry(tenantMetrics()))

describe('metric definitions (observability standard)', () => {
  it('are Tier 3: billing_billing_* (tenant) or billing_operator_* (operator), never platform_*, a registry metric or a legacy name', () => {
    expect(metricPrefix('billing')).toBe('billing_billing_')
    expect(metricPrefix('billing-operator')).toBe('billing_operator_')
    for (const { name } of PAIRS) {
      expect(name, name).toMatch(/^billing_(billing|operator)_[a-z0-9_]+$/)
      expect(registryNames.has(name), name).toBe(false)
      expect(registry.legacyNames, name).not.toContain(name)
      expect(registry.exemptPrefixes.some((p) => name.startsWith(p)), name).toBe(false)
    }
  })

  it('end counters in _total and histograms in _seconds', () => {
    for (const { name, def } of PAIRS) expect(name, name).toMatch(def.type === 'counter' ? /_total$/ : /_seconds$/)
  })

  it('declare no central or prohibited label, at most 8, each with a closed value set from the registry vocabulary where there is one', () => {
    for (const { name, def } of PAIRS) {
      const labels = Object.keys(def.labels)
      expect(labels.length, name).toBeLessThanOrEqual(8)
      for (const label of labels) {
        expect(label, name).toMatch(/^[a-z][a-z0-9_]*$/)
        expect(registry.constLabels, name).not.toContain(label)
        expect(registry.prohibitedLabels, name).not.toContain(label)
        expect(registry.prohibitedLabelSuffixes.some((x) => label.endsWith(x)), `${name} ${label}`).toBe(false)
        const values = def.labels[label]!
        expect(values.length, `${name} ${label}`).toBeGreaterThan(0)
        expect(new Set(values).size, `${name} ${label}: duplicate values`).toBe(values.length)
        const vocabulary = registry.labels[label]?.values
        if (vocabulary) for (const v of values) expect(vocabulary, `${name} ${label}=${v}`).toContain(v)
      }
    }
  })

  it('keep the series count per environment small (the product of each metric\'s label value sets)', () => {
    for (const { name, def } of PAIRS) {
      const n = Object.values(def.labels).reduce((a, v) => a * v.length, 1)
      expect(n, name).toBeLessThanOrEqual(200)
    }
  })

  it('are accepted by the SDK, which injects domain, service and environment', async () => {
    await inShell()
    const sample: Record<string, Record<string, string>> = {
      apiRequests: { source: 'billing', method: 'GET', outcome: 'success' },
      apiRequestDuration: { source: 'billing', outcome: 'success' },
      purchases: { kind: 'seats', outcome: 'success' },
      purchaseActivationDuration: { kind: 'addon' },
      operatorWrites: { action: 'invoice.refund', outcome: 'success' },
    }
    const tenant = tenantRecorder() as (k: string, v: number, l: unknown) => void
    const operator = operatorRecorder() as (k: string, v: number, l: unknown) => void
    for (const k of Object.keys(TENANT_METRICS)) tenant(k, 1, sample[k])
    for (const k of Object.keys(OPERATOR_METRICS)) operator(k, 1, sample[k])
    const inventory = renderMetricInventory()
    for (const { mfe, name, def } of PAIRS) {
      expect(inventory, name).toContain(`# TYPE ${name} ${def.type}`)
      for (const line of series(name)) expect(line).toMatch(new RegExp(`domain="billing",environment="test",.*service="${mfe}"`))
    }
  })

  it('give each remote only its own metrics (the other remote\'s vocabulary stays out of its bundle)', () => {
    expect(Object.keys(TENANT_METRICS).sort()).toEqual(['apiRequestDuration', 'apiRequests', 'purchaseActivationDuration', 'purchases'])
    expect(Object.keys(OPERATOR_METRICS).sort()).toEqual(['apiRequestDuration', 'apiRequests', 'operatorWrites'])
  })

  it('match the inventory in docs/observability/metrics.md', () => {
    const doc = readFileSync(join(ROOT, 'docs/observability/metrics.md'), 'utf8')
    const rows = new Map([...doc.matchAll(/^\| `(billing_(?:billing|operator)_[a-z0-9_]+)` \| (\w+) \| (\w[\w-]*) \| ([^|]*) \| ([^|]*) \|$/gm)].map((m) => [m[1]!, m]))
    expect([...rows.keys()].sort()).toEqual(PAIRS.map((p) => p.name).sort())
    for (const { mfe, name, def } of PAIRS) {
      const row = rows.get(name)!
      expect(row[2], name).toBe(def.type)
      expect(row[3], name).toBe(mfe)
      const labels = Object.entries(def.labels)
        .map(([l, vs]) => (vs.length > 8 ? `\`${l}\` (${vs.length} values, see below)` : `\`${l}\` (${vs.map((v) => `\`${v}\``).join(', ')})`))
        .join(', ')
      expect(row[4]!.trim(), name).toBe(labels || '—')
      expect(row[5]!.trim(), name).toBe(def.help)
    }
    for (const a of OPERATOR_ACTIONS) expect(doc, a).toContain(`\`${a}\``)
  })
})

describe('recording', () => {
  it('records nothing until the App wires a recorder, and nothing in the other remote\'s names', async () => {
    await inShell()
    // The tenant remote has no operator metric: its vocabulary has no `writes_total`.
    expect(series('billing_billing_writes_total')).toEqual([])
    expect(series('billing_operator_purchases_total')).toEqual([])
  })

  it('records nothing and warns once without the remote in the manifest (standalone)', () => {
    const { logs } = startPlatform()
    const record = tenantRecorder()
    expect(() => {
      record('purchases', 1, { kind: 'seats', outcome: 'success' })
      record('purchases', 1, { kind: 'seats', outcome: 'success' })
    }).not.toThrow()
    expect(series('billing_billing_purchases_total')).toEqual([])
    expect(logs.filter((l) => l.message === 'billing metrics unavailable').length).toBeLessThanOrEqual(1)
  })

  it('leaves run-time validation to the SDK: it drops a value outside a registry vocabulary', async () => {
    await inShell()
    tenantRecorder()('purchases', 1, { kind: 'seats', outcome: 'timeout' as never })
    expect(series('billing_billing_purchases_total')).toEqual([])
  })

  it('counts and times each API call by the service that answered, never by route or tenant', async () => {
    await inShell()
    setTelemetry(tenantMetrics())
    const ok = { get: async () => ({ data: {} }), post: async () => { throw Object.assign(new Error('x'), { status: 409 }) }, put: async () => { throw new Error('net') } } as never
    const http = makeHttp(ok, 'billing')
    await http.get('/v1/tenants/:id/subscription')
    await http.post('/v1/tenants/:id/seats').catch(() => undefined)
    await http.put('/v1/tenants/:id/billing-contact').catch(() => undefined)
    const lines = bare(series('billing_billing_api_requests_total'))
    expect(lines).toHaveLength(3)
    expect(lines.every((l) => /service="billing"/.test(l) && !/tenant|route|path/.test(l))).toBe(true)
    expect(lines.some((l) => l.includes('method="GET"') && l.includes('outcome="success"'))).toBe(true)
    expect(series('billing_billing_api_request_duration_seconds_count').length).toBeGreaterThan(0)
  })
})

describe('operator writes', () => {
  function open(run: () => Promise<unknown>) {
    const { Wrapper } = platformNow()
    return render(
      <MemoryRouter>
        <Wrapper>
          <NsProvider ns="billing-operator">
            <ActionDialog platform action="usage.limitsync" title="Do it" open onClose={() => undefined} fields={[{ name: 'n', label: 'Count', type: 'number', required: true }]} confirmLabel={() => 'Apply'} run={run} />
          </NsProvider>
        </Wrapper>
      </MemoryRouter>,
    )
  }
  async function submit() {
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Count'), '5')
    await user.type(screen.getByLabelText(/Reason/), 'Customer asked by ticket 4411')
    await user.click(screen.getByRole('button', { name: /^Apply/ }))
  }
  const fail = (status: number) => new ApiFailure({ code: 'X', status, fields: [], ext: {}, source: 'billing' })

  it.each([
    ['success', async () => undefined, 'success'],
    ['a refusal (4xx)', async () => { throw fail(409) }, 'failure'],
    ['a fault (5xx)', async () => { throw fail(503) }, 'error'],
  ] as const)('counts a write that ends in %s', async (_name, run, outcome) => {
    await inShell()
    setTelemetry(operatorMetrics())
    open(run)
    await submit()
    await waitFor(() => expect(series('billing_operator_writes_total').length).toBe(1))
    expect(bare(series('billing_operator_writes_total'))[0]).toBe(
      `billing_operator_writes_total{action="usage.limitsync",domain="billing",environment="test",outcome="${outcome}",service="billing-operator"}`,
    )
  })
})
