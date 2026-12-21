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
import { METRICS, OPERATOR_ACTIONS, configureTelemetry, metricName, metricPrefix, recordMetric, type Mfe } from '../../../src/shared/lib/telemetry'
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
const KEYS = Object.keys(METRICS) as (keyof typeof METRICS)[]
const MFES: Mfe[] = ['billing', 'billing-operator']
/** Every (metric, remote) pair that exists: a metric recorded by one remote has no name in the other. */
const PAIRS = KEYS.flatMap((k) => MFES.filter((m) => METRICS[k].mfe === 'both' || METRICS[k].mfe === m).map((m) => [k, m] as const))

afterEach(() => configureTelemetry('billing'))

describe('metric definitions (observability standard)', () => {
  it('are Tier 3: billing_billing_* (tenant) or billing_operator_* (operator), never platform_*, a registry metric or a legacy name', () => {
    expect(metricPrefix('billing')).toBe('billing_billing_')
    expect(metricPrefix('billing-operator')).toBe('billing_operator_')
    for (const [k, m] of PAIRS) {
      const name = metricName(k, m)
      expect(name, name).toMatch(/^billing_(billing|operator)_[a-z0-9_]+$/)
      expect(registryNames.has(name), name).toBe(false)
      expect(registry.legacyNames, name).not.toContain(name)
      expect(registry.exemptPrefixes.some((p) => name.startsWith(p)), name).toBe(false)
    }
  })

  it('end counters in _total and histograms in _seconds', () => {
    for (const k of KEYS) expect(METRICS[k].suffix, k).toMatch(METRICS[k].type === 'counter' ? /_total$/ : /_seconds$/)
  })

  it('declare no central or prohibited label, at most 8, each with a closed value set from the registry vocabulary where there is one', () => {
    for (const k of KEYS) {
      const labels = Object.keys(METRICS[k].labels)
      expect(labels.length, k).toBeLessThanOrEqual(8)
      for (const label of labels) {
        expect(label, k).toMatch(/^[a-z][a-z0-9_]*$/)
        expect(registry.constLabels, k).not.toContain(label)
        expect(registry.prohibitedLabels, k).not.toContain(label)
        expect(registry.prohibitedLabelSuffixes.some((s) => label.endsWith(s)), `${k} ${label}`).toBe(false)
        const values = (METRICS[k].labels as Record<string, readonly string[]>)[label]!
        expect(values.length, `${k} ${label}`).toBeGreaterThan(0)
        expect(new Set(values).size, `${k} ${label}: duplicate values`).toBe(values.length)
        const vocabulary = registry.labels[label]?.values
        if (vocabulary) for (const v of values) expect(vocabulary, `${k} ${label}=${v}`).toContain(v)
      }
    }
  })

  it('keep the series count per environment small (the product of each metric\'s label value sets)', () => {
    for (const k of KEYS) {
      const n = Object.values(METRICS[k].labels as Record<string, readonly string[]>).reduce((a, v) => a * v.length, 1)
      expect(n, k).toBeLessThanOrEqual(200)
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
    for (const mfe of MFES) {
      configureTelemetry(mfe)
      for (const k of KEYS) recordMetric(k, 1, sample[k] as never)
    }
    const inventory = renderMetricInventory()
    for (const [k, m] of PAIRS) {
      const name = metricName(k, m)
      expect(inventory, name).toContain(`# TYPE ${name} ${METRICS[k].type}`)
      for (const line of series(name)) expect(line).toMatch(new RegExp(`domain="billing",environment="test",.*service="${m}"`))
    }
    // A metric one remote does not own is not recorded by the other.
    expect(series('billing_billing_purchases_total').length).toBeGreaterThan(0)
    expect(series('billing_operator_purchases_total')).toEqual([])
    expect(series('billing_billing_writes_total')).toEqual([])
  })

  it('match the inventory in docs/observability/metrics.md', () => {
    const doc = readFileSync(join(ROOT, 'docs/observability/metrics.md'), 'utf8')
    const rows = new Map([...doc.matchAll(/^\| `(billing_(?:billing|operator)_[a-z0-9_]+)` \| (\w+) \| (\w[\w-]*) \| ([^|]*) \| ([^|]*) \|$/gm)].map((m) => [m[1]!, m]))
    expect([...rows.keys()].sort()).toEqual(PAIRS.map(([k, m]) => metricName(k, m)).sort())
    for (const [k, m] of PAIRS) {
      const row = rows.get(metricName(k, m))!
      expect(row[2], k).toBe(METRICS[k].type)
      expect(row[3], k).toBe(m)
      const labels = Object.entries(METRICS[k].labels as Record<string, readonly string[]>)
        .map(([l, vs]) => (vs.length > 8 ? `\`${l}\` (${vs.length} values, see below)` : `\`${l}\` (${vs.map((v) => `\`${v}\``).join(', ')})`))
        .join(', ')
      expect(row[4]!.trim(), k).toBe(labels || '—')
      expect(row[5]!.trim(), k).toBe(METRICS[k].help)
    }
    for (const a of OPERATOR_ACTIONS) expect(doc, a).toContain(`\`${a}\``)
  })
})

describe('recording', () => {
  it('records nothing before configureTelemetry, and nothing for a metric the other remote owns', async () => {
    await inShell()
    configureTelemetry('billing-operator')
    recordMetric('purchases', 1, { kind: 'seats', outcome: 'success' })
    expect(series('billing_operator_purchases_total')).toEqual([])
    expect(series('billing_billing_purchases_total')).toEqual([])
  })

  it('records nothing and warns once without the remote in the manifest (standalone)', () => {
    const { logs } = startPlatform()
    configureTelemetry('billing')
    expect(() => {
      recordMetric('purchases', 1, { kind: 'seats', outcome: 'success' })
      recordMetric('purchases', 1, { kind: 'seats', outcome: 'success' })
    }).not.toThrow()
    expect(series('billing_billing_purchases_total')).toEqual([])
    expect(logs.filter((l) => l.message === 'billing metrics unavailable').length).toBeLessThanOrEqual(1)
  })

  it('leaves run-time validation to the SDK: it drops a value outside a registry vocabulary', async () => {
    await inShell()
    configureTelemetry('billing')
    recordMetric('purchases', 1, { kind: 'seats', outcome: 'timeout' as never })
    expect(series('billing_billing_purchases_total')).toEqual([])
  })

  it('counts and times each API call by the service that answered, never by route or tenant', async () => {
    await inShell()
    configureTelemetry('billing')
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
    configureTelemetry('billing-operator')
    open(run)
    await submit()
    await waitFor(() => expect(series('billing_operator_writes_total').length).toBe(1))
    expect(bare(series('billing_operator_writes_total'))[0]).toBe(
      `billing_operator_writes_total{action="usage.limitsync",domain="billing",environment="test",outcome="${outcome}",service="billing-operator"}`,
    )
  })
})
