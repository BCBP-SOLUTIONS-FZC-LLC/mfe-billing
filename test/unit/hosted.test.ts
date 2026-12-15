import { describe, expect, it } from '@rstest/core'
import { asHostedUrl, isHostedUrl } from '../../src/shared/domain/hosted'
import { redirectToProvider } from '../../src/shared/lib/hostedRedirect'

describe('HostedUrl (COM-UX-2)', () => {
  it('accepts https on an allow-listed host', () => {
    expect(isHostedUrl('https://checkout.stripe.com/c/pay/cs_1')).toBe(true)
    expect(isHostedUrl('https://invoice.stripe.com/i/x')).toBe(true)
    expect(isHostedUrl('https://CHECKOUT.STRIPE.COM/x')).toBe(true)
  })
  it.each([
    ['http plain', 'http://checkout.stripe.com/x'],
    ['javascript', 'javascript:alert(1)'],
    ['data', 'data:text/html,x'],
    ['lookalike suffix', 'https://checkout.stripe.com.evil.example/x'],
    ['lookalike prefix', 'https://evilcheckout.stripe.com/x'],
    ['userinfo trick', 'https://checkout.stripe.com@evil.example/x'],
    ['userinfo with credentials', 'https://user:pw@checkout.stripe.com/x'],
    ['explicit port', 'https://checkout.stripe.com:8443/x'],
    ['relative', '/billing'],
    ['empty', ''],
    ['unlisted stripe host', 'https://js.stripe.com/v3'],
  ])('refuses %s', (_n, url) => {
    expect(isHostedUrl(url)).toBe(false)
    expect(asHostedUrl(url)).toBeUndefined()
  })
  it('refuses non-strings', () => {
    expect(isHostedUrl(undefined)).toBe(false)
    expect(isHostedUrl(42)).toBe(false)
  })
  it('honours a configured allow-list', () => {
    expect(isHostedUrl('https://pay.example.com/x', ['pay.example.com'])).toBe(true)
    expect(isHostedUrl('https://checkout.stripe.com/x', ['pay.example.com'])).toBe(false)
  })
  it('navigates only through the injected assign', () => {
    const seen: string[] = []
    const url = asHostedUrl('https://checkout.stripe.com/x')
    if (!url) throw new Error('expected a HostedUrl')
    redirectToProvider(url, (u) => seen.push(u))
    expect(seen).toEqual(['https://checkout.stripe.com/x'])
  })
})
