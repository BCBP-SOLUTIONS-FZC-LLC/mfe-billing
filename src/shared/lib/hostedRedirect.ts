import { telemetry } from '../application/telemetry'
import { asHostedUrl, DEFAULT_HOSTED_ALLOW_LIST, type HostedUrl } from '../domain/hosted'

/** The allow-list from the runtime config (`billing.hostedAllowList`), else the Phase 1 default. */
export function hostedAllowList(flags: Readonly<Record<string, unknown>> | undefined): readonly string[] {
  const v = flags?.['billing.hostedAllowList']
  return Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : DEFAULT_HOSTED_ALLOW_LIST
}

/** Validates a Billing-supplied URL; returns undefined (and the caller shows an error) if it is not allow-listed. */
export function toHostedUrl(raw: unknown, allow?: readonly string[]): HostedUrl | undefined {
  const url = asHostedUrl(raw, allow)
  // A provider URL that is not on the allow-list is a Billing or config fault worth seeing. The URL itself is not logged.
  if (!url) telemetry().log('warn', 'billing provider url rejected', { reason: typeof raw === 'string' ? 'not_allow_listed' : 'missing' })
  return url
}

/** The one place that leaves the app for a provider page. Only a HostedUrl can be passed. */
export function redirectToProvider(url: HostedUrl, assign: (u: string) => void = (u) => window.location.assign(u)): void {
  assign(url)
}
