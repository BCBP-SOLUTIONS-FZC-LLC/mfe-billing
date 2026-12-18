import { useSearchParams } from 'react-router-dom'
import { useMsg } from '../../../shared/lib/i18n'

/** Context banner for deep links from the AI screens (`?from=ai-quota`). Cosmetic only. */
export function AiQuotaBanner() {
  const t = useMsg()
  const [params] = useSearchParams()
  if (params.get('from') !== 'ai-quota') return null
  return <p role="status" className="rounded-lg border border-aura-border bg-aura-surface px-4 py-2 text-sm text-aura-text">{t('aiQuota.banner')}</p>
}
