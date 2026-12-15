import { useMsg } from '../../lib/i18n'
import { pickKey } from '../../lib/errorMessage'
import type { AppError } from '../../domain/errors'

/** A failed section: message by error code (never the server's detail), copyable trace id, Retry. */
export function ProblemPanel({ error, onRetry, context }: { error: AppError; onRetry?: () => void; context?: string }) {
  const t = useMsg()
  const { key, params } = pickKey(error, (k) => t(k) !== k, context)
  return (
    <div role="alert" className="alert alert-error alert-soft flex-col items-start gap-2" data-testid="problem-panel">
      <p>{t(key, params)}</p>
      <div className="flex items-center gap-2">
        {onRetry && (
          <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={onRetry}>
            {t('common.retry')}
          </button>
        )}
        {error.traceId && (
          <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => void navigator.clipboard?.writeText(error.traceId ?? '')}>
            {t('common.copyDetails')}
          </button>
        )}
      </div>
    </div>
  )
}

export function Skeleton({ label }: { label?: string }) {
  const t = useMsg()
  return <div className="skeleton h-24 w-full" role="status" aria-label={label ?? t('common.loading')} />
}
