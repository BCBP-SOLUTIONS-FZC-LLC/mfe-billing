import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@rstest/core'
import common from '../../src/shared/infrastructure/configuration/locales/common.json'
import tenant from '../../src/tenant/locales/en.json'
import operator from '../../src/operator/locales/en.json'
import tenantShared from '../../src/operator/locales/tenantShared.json'

const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]))
const files = (dir: string) => walk(dir).filter((f) => /\.tsx?$/.test(f) && !f.includes('/generated/'))
const literalKeys = (dir: string) => new Set(files(dir).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)].map((m) => m[1] as string)))

describe('message catalogues', () => {
  it('every literal t(\'key\') in the tenant build and its shared code exists', () => {
    const have = new Set(Object.keys({ ...common, ...tenant }))
    const used = new Set([...literalKeys('src/tenant'), ...literalKeys('src/shared')])
    expect([...used].filter((k) => !have.has(k))).toEqual([])
  })
  it('every literal t(\'key\') in the operator build and its shared code exists', () => {
    const have = new Set(Object.keys({ ...common, ...tenantShared, ...operator }))
    const used = new Set([...literalKeys('src/operator'), ...literalKeys('src/shared')])
    expect([...used].filter((k) => !have.has(k))).toEqual([])
  })
  it('no message is empty', () => {
    for (const [k, v] of Object.entries({ ...common, ...tenant, ...operator })) expect(v, k).not.toBe('')
  })
})
