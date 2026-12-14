// The production operator harness build (the real `billing-operator` remote, signed in as a platform operator on
// the SDK test platform) against the operator routes of the mock: each page loads clean, passes axe in both colour
// schemes, and the operator bundle never calls a tenant route.
import { expect, type Page } from '@playwright/test'
import { wcagViolations } from './axe'
import { ACME, HARNESS_BAR, quiesce, OPERATOR, test, useTheme, watch } from './helpers'

const PAGES = [
  { path: '/shortfalls', heading: 'Shortfall queue' },
  { path: '/reconciliation', heading: 'Reconciliation' },
  { path: '/price-book', heading: 'Price book and token packs' },
  { path: '/certifications', heading: 'Provider certifications' },
  { path: '/reports', heading: 'Reports and sync health' },
  { path: `/tenants/${ACME}/subscription?slug=acme`, heading: 'Acme Corp' },
] as const

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })

for (const p of PAGES) {
  test(`${p.heading}: loads clean and shows its heading`, async ({ page }) => {
    const w = watch(page)
    await page.goto(`${OPERATOR}${p.path}`)
    await expect(h1(page, p.heading)).toBeVisible()
    await expect(page.locator('[aria-busy="true"], .skeleton')).toHaveCount(0)
    expect(w.failed, 'failed requests').toEqual([])
    expect(w.problems, 'page and console errors').toEqual([])
    expect(w.api.filter((r) => r.includes('/api/v1/tenants/')), 'tenant routes from the operator bundle').toEqual([])
  })

  for (const scheme of ['light', 'dark'] as const) {
    test(`${p.heading}: no WCAG 2.1 A/AA violations (${scheme})`, async ({ page }) => {
      await page.goto(`${OPERATOR}${p.path}`)
      await useTheme(page, scheme)
      await expect(h1(page, p.heading)).toBeVisible()
      await expect(page.locator('[aria-busy="true"], .skeleton')).toHaveCount(0)
      await quiesce(page)
      expect(await wcagViolations(page, [HARNESS_BAR], [])).toEqual([])
    })
  }
}

test('reloads a deep route', async ({ page }) => {
  await page.goto(`${OPERATOR}/tenants/${ACME}/subscription?slug=acme`)
  await expect(h1(page, 'Acme Corp')).toBeVisible()
  await page.reload()
  await expect(h1(page, 'Acme Corp')).toBeVisible()
})

test('the operator app never calls a tenant route, across every page', async ({ page }) => {
  const w = watch(page)
  for (const p of PAGES) {
    await page.goto(`${OPERATOR}${p.path}`)
    await expect(h1(page, p.heading)).toBeVisible()
  }
  expect(w.api.length).toBeGreaterThan(0)
  expect(w.api.filter((r) => r.includes('/api/v1/tenants/'))).toEqual([])
  expect(w.api.every((r) => r.includes('/api/v1/operator/'))).toBe(true)
})
