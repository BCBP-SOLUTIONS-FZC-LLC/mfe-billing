// Builds the two harness pages the browser suite serves: the real tenant and operator apps with the SDK test
// platform (dev/harness*.tsx), as production builds. Each lands in dist/harness-<target>/. Only the `harness`
// rsbuild environment is built (`--environment harness`), so dist/tenant and dist/operator are not touched.
import { spawnSync } from 'node:child_process'
import { cpSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '../..')
for (const target of ['tenant', 'operator']) {
  const r = spawnSync('npx', ['rsbuild', 'build', '--environment', 'harness'], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, BILLING_HARNESS: '1', BUILD_TARGET: target } })
  if (r.status !== 0) process.exit(r.status ?? 1)
  rmSync(resolve(ROOT, `dist/harness-${target}`), { recursive: true, force: true })
  cpSync(resolve(ROOT, 'dist/harness'), resolve(ROOT, `dist/harness-${target}`), { recursive: true })
}
rmSync(resolve(ROOT, 'dist/harness'), { recursive: true, force: true })
