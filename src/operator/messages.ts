import { registerNamespace } from '@bcbp-solutions-fzc-llc/frontend-sdk/i18n'
import common from '../shared/infrastructure/configuration/locales/common.json'
import operator from './locales/en.json'
import tenantShared from './locales/tenantShared.json'

export const EN: Record<string, string> = { ...common, ...tenantShared, ...operator }
export function registerMessages(): void {
  registerNamespace('billing-operator', async (locale) => (locale.split('-')[0] === 'en' ? EN : {}))
}
registerMessages()
