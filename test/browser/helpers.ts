import { expect, test as base, type Page } from '@playwright/test'

export const TENANT = '/t/acme/billing'
export const OPERATOR = '/operator/billing'
export const ACME = '11111111-1111-4111-8111-111111111111'

/** The dev harness's own toolbar: fixed chrome, not part of the product, so axe skips it. */
export const HARNESS_BAR = 'body > form, body > div:not(#app)'

export type Watch = { problems: string[]; failed: string[]; api: string[] }

/** Records page errors, console errors, failed requests and every /api request URL path. */
export function watch(page: Page): Watch {
  const w: Watch = { problems: [], failed: [], api: [] }
  page.on('pageerror', (e) => w.problems.push(`pageerror: ${e}`))
  page.on('console', (m) => m.type() === 'error' && w.problems.push(`console: ${m.text()}`))
  page.on('requestfailed', (r) => w.failed.push(`${r.method()} ${r.url()} ${r.failure()?.errorText ?? ''}`))
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) w.api.push(`${r.method()} ${u.pathname}`) })
  return w
}

/** Fresh mock state (the server restarts it) before every test: no test depends on another. */
export const test = base.extend<{ scheme: 'light' | 'dark' }>({
  scheme: ['light', { option: true }],
})
test.beforeEach(async ({ request }) => {
  expect((await request.get('/__test/reset')).status()).toBe(204)
})

/** The shell sets data-theme on <html>; the harness has no shell, so the test does (after the page has loaded). */
export async function useTheme(page: Page, scheme: 'light' | 'dark') {
  await page.emulateMedia({ colorScheme: scheme })
  await page.evaluate((s) => document.documentElement.setAttribute('data-theme', s), scheme)
}

/** Before axe: every read has returned and no transition is mid-way (axe would sample a half-faded colour). */
export async function quiesce(page: Page) {
  await page.waitForLoadState('networkidle')
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' })
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
}
