import { registerNamespace } from '@bcbp-solutions-fzc-llc/frontend-sdk/i18n'
import common from '../shared/infrastructure/configuration/locales/common.json'
import tenant from './locales/en.json'

export const EN: Record<string, string> = { ...common, ...tenant }
export function registerMessages(): void {
  registerNamespace('billing', async (locale) => (locale.split('-')[0] === 'en' ? EN : {}))
}
registerMessages()
