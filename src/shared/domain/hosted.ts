// A provider-hosted page URL: only ever taken from a Billing response, https, on an allow-listed host
// (COM-UX-2, spec §7.6). Never built in the browser, never from a query parameter.
export type HostedUrl = string & { readonly __brand: 'HostedUrl' }

export const DEFAULT_HOSTED_ALLOW_LIST: readonly string[] = ['checkout.stripe.com', 'invoice.stripe.com', 'billing.stripe.com']

export function isHostedUrl(raw: unknown, allowList: readonly string[] = DEFAULT_HOSTED_ALLOW_LIST): boolean {
  if (typeof raw !== 'string') return false
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return false
  }
  if (u.protocol !== 'https:') return false
  if (u.username !== '' || u.password !== '') return false
  if (u.port !== '') return false
  return allowList.includes(u.hostname.toLowerCase())
}

export function asHostedUrl(raw: unknown, allowList: readonly string[] = DEFAULT_HOSTED_ALLOW_LIST): HostedUrl | undefined {
  return isHostedUrl(raw, allowList) ? (raw as HostedUrl) : undefined
}
