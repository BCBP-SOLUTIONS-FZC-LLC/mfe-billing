// The production tenant harness build (the real `billing` remote on the SDK test platform) against the mock
// Commercial APIs: every page loads clean and passes axe in both colour schemes, the seat purchase runs to done
// without ever offering to pay again, the fault modes render calmly, narrow widths do not scroll sideways,
// deep routes reload, and the tenant bundle never calls an operator route.
import { expect, type Page } from '@playwright/test'
import { wcagViolations } from './axe'
import { HARNESS_BAR, quiesce, TENANT, test, useTheme, watch } from './helpers'

const PAGES: readonly { path: string; heading: string; label?: string }[] = [
  { path: '', heading: 'Plan and billing' },
  { path: '/usage', heading: 'Usage' },
  { path: '/seats', heading: 'Seats' },
  { path: '/add-ons', heading: 'Token add-ons' },
  { path: '/invoices', heading: 'Invoices and payment' },
  { path: '/history', heading: 'Subscription history' },
  // The AI screens' deep link (LLM spec §5.6): the context banner, in both themes and at 360px.
  { path: '/usage?from=ai-quota', heading: 'Usage', label: 'Usage with the AI-quota banner' },
]

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })

/** Every read the page makes has been answered: nothing is loading any more. */
async function settled(page: Page) {
  await expect(page.locator('[aria-busy="true"], .skeleton')).toHaveCount(0)
}

for (const p of PAGES) {
  test(`${p.label ?? p.heading}: loads clean and shows its heading`, async ({ page }) => {
    const w = watch(page)
    await page.goto(`${TENANT}${p.path}`)
    await expect(h1(page, p.heading)).toBeVisible()
    await settled(page)
    expect(w.failed, 'failed requests').toEqual([])
    expect(w.problems, 'page and console errors').toEqual([])
    expect(w.api.length, 'the page reads from the API').toBeGreaterThan(0)
    expect(w.api.filter((r) => r.includes('/api/v1/operator/')), 'operator routes from the tenant bundle').toEqual([])
  })

  for (const scheme of ['light', 'dark'] as const) {
    test(`${p.label ?? p.heading}: no WCAG 2.1 A/AA violations (${scheme})`, async ({ page }) => {
      await page.goto(`${TENANT}${p.path}`)
      await useTheme(page, scheme)
      await expect(h1(page, p.heading)).toBeVisible()
      await settled(page)
      await quiesce(page)
      expect(await wcagViolations(page, [HARNESS_BAR])).toEqual([])
    })
  }

  test(`${p.label ?? p.heading}: no horizontal scroll at 360px`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto(`${TENANT}${p.path}`)
    await expect(h1(page, p.heading)).toBeVisible()
    await settled(page)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    // Name what sticks out, so a failure on a runner with other fonts says where, not only by how much.
    const wide = overflow > 0 ? await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth).slice(0, 6).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)} right=${Math.round(e.getBoundingClientRect().right)}`)) : []
    expect(overflow, `sticks out: ${wide.join(' | ')}`).toBeLessThanOrEqual(0)
  })
}

test('reloads a deep route, and an unknown path goes to the plan page', async ({ page }) => {
  await page.goto(`${TENANT}/invoices`)
  await expect(h1(page, 'Invoices and payment')).toBeVisible()
  await page.reload()
  await expect(h1(page, 'Invoices and payment')).toBeVisible()
  await page.goto(`${TENANT}/nowhere`)
  await expect(h1(page, 'Plan and billing')).toBeVisible()
})

test('the server answers a missing asset with 404, never the harness page', async ({ request }) => {
  const r = await request.get('/assets/nope.js')
  expect(r.status()).toBe(404)
  expect((await request.get('/harness.html')).status()).toBe(404)
})

test('buy seats: preview, confirm, processing, activating, done, and never a pay-again button', async ({ page }) => {
  test.setTimeout(90_000)
  const w = watch(page)
  await page.goto(`${TENANT}/seats?buy=2`)
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('50 seats now, 52 after this purchase.')).toBeVisible()
  await expect(dialog.getByText('Due now:')).toBeVisible()
  const pay = dialog.getByRole('button', { name: /^Pay / })
  await expect(pay).toBeEnabled()
  await pay.click()

  const tracker = page.getByTestId('purchase-tracker')
  const noPayAgain = async () => {
    await expect(page.getByRole('button', { name: /^Pay /i })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /secure payment|pay again|retry payment/i })).toHaveCount(0)
  }
  await expect(tracker).toHaveAttribute('data-state', 'processing')
  await expect(tracker).toContainText('Processing payment')
  await noPayAgain()
  await expect(tracker).toHaveAttribute('data-state', 'paid_activating', { timeout: 20_000 })
  await expect(tracker).toContainText('Payment received')
  await noPayAgain()
  await expect(tracker).toHaveAttribute('data-state', 'done', { timeout: 30_000 })
  await expect(tracker).toContainText('You now have 52 licensed seats.')
  await noPayAgain()
  expect(w.api.filter((r) => r.startsWith('POST') && r.endsWith('/seats/purchases')), 'one purchase request').toHaveLength(1)
  expect(w.problems).toEqual([])
})

test.describe('fault modes', () => {
  test('past-due: a calm payment-issue message, the page still works', async ({ page }) => {
    await page.goto(`${TENANT}/invoices?fault=past-due`)
    await expect(h1(page, 'Invoices and payment')).toBeVisible()
    await expect(page.getByText('Payment issue').first()).toBeVisible()
  })

  test('cancelled: says so and offers reactivation', async ({ page }) => {
    await page.goto(`${TENANT}?fault=cancelled`)
    await expect(h1(page, 'Plan and billing')).toBeVisible()
    await expect(page.getByText(/cancelled/i).first()).toBeVisible()
    await expect(page.getByRole('button', { name: /reactivate/i }).or(page.getByRole('link', { name: /reactivate/i })).first()).toBeVisible()
  })

  test('read-only: no purchase or change control is enabled', async ({ page }) => {
    await page.goto(`${TENANT}/seats?fault=read-only`)
    await expect(h1(page, 'Seats')).toBeVisible()
    await settled(page)
    for (const name of ['Buy seats', 'Reduce seats']) {
      const b = page.getByRole('button', { name, exact: true })
      if (await b.count()) await expect(b).toBeDisabled()
    }
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Buy seats', exact: true }).and(page.locator(':enabled'))).toHaveCount(0)
  })

  test('readonly workspace (context flag): buying seats is disabled', async ({ page }) => {
    await page.goto(`${TENANT}/seats?readonly=1`)
    await expect(h1(page, 'Seats')).toBeVisible()
    await settled(page)
    const b = page.getByRole('button', { name: 'Buy seats', exact: true })
    if (await b.count()) await expect(b).toBeDisabled()
  })

  test('token-packs-off: add-ons page says they are unavailable', async ({ page }) => {
    await page.goto(`${TENANT}/add-ons?fault=token-packs-off`)
    await expect(h1(page, 'Token add-ons')).toBeVisible()
    await expect(page.getByText("Token add-ons aren't available yet.")).toBeVisible()
    await expect(page.getByRole('button', { name: 'Buy', exact: true })).toHaveCount(0)
  })

  test('not-metered: usage page renders its sections with no error panel', async ({ page }) => {
    await page.goto(`${TENANT}/usage?fault=not-metered`)
    await expect(h1(page, 'Usage')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'LLM tokens this month' }).first()).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('no-entitlements: the plan page still renders', async ({ page }) => {
    await page.goto(`${TENANT}?fault=no-entitlements`)
    await expect(h1(page, 'Plan and billing')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Your subscription' })).toBeVisible()
    await expect(page.getByText('Your limits are being set up.')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})

test('the tenant app never calls an operator route, across every page', async ({ page }) => {
  const w = watch(page)
  for (const p of PAGES) {
    await page.goto(`${TENANT}${p.path}`)
    await expect(h1(page, p.heading)).toBeVisible()
  }
  expect(w.api.length).toBeGreaterThan(0)
  expect(w.api.filter((r) => r.includes('/v1/operator/'))).toEqual([])
})
