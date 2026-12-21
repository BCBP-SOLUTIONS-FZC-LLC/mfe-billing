import { loadManifest } from '@bcbp-solutions-fzc-llc/frontend-sdk/mfe'
import { renderMetricInventory } from '@bcbp-solutions-fzc-llc/frontend-sdk/testing'
import { startPlatform } from './platform'

/** Both remotes in the manifest, as web-shell loads them before ./App: the SDK scopes metrics by it. */
export async function inShell(o: Parameters<typeof startPlatform>[0] = {}) {
  const platform = startPlatform(o)
  const real = globalThis.fetch
  globalThis.fetch = (async () =>
    Response.json({
      billing: { entry: '/remotes/billing/0.1.0/remoteEntry.js', version: '0.1.0', ownerDomain: 'billing' },
      'billing-operator': { entry: '/remotes/billing-operator/0.1.0/remoteEntry.js', version: '0.1.0', ownerDomain: 'billing' },
    })) as typeof fetch
  await loadManifest()
  globalThis.fetch = real
  return platform
}

/** The recorded series of `name` (Prometheus text from the SDK), without HELP/TYPE lines. */
export const series = (name: string) => renderMetricInventory().split('\n').filter((l) => l.startsWith(`${name}{`) || l.startsWith(`${name} `))
export const bare = (lines: string[]) => lines.map((l) => l.replace(/ [\d.e+-]+$/, ''))
