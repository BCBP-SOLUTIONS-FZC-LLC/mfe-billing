// axe-core in the page: WCAG 2.1 A and AA only (landmark rules are best practice, and the shell supplies <main>). `exclude` (selectors) is for the dev harness's own
// toolbar (not part of the product), never for the app.
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

export type Violation = { id: string; impact: string | null; help: string; targets: string[] }

/** WCAG 2.1 A/AA violations on the page as it is now, one entry per rule with the failing nodes. */
export async function wcagViolations(page: Page, exclude: string[] = [], skipRules: string[] = []): Promise<Violation[]> {
  await page.addScriptTag({ content: axeSource })
  return page.evaluate(async ([skip, off]) => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, o: unknown) => Promise<{ violations: { id: string; impact: string | null; help: string; nodes: { target: string[] }[] }[] }> } }).axe
    const result = await axe.run(skip.length ? { include: [['html']], exclude: skip.map((s) => [s]) } : document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, rules: Object.fromEntries(off.map((id) => [id, { enabled: false }])) })
    return result.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, targets: v.nodes.map((n) => n.target.join(' ')) }))
  }, [exclude, skipRules] as [string[], string[]])
}
