import { useEffect, useState, type ReactNode } from 'react'
import { useMsg } from '../../lib/i18n'

export interface PreviewConfirmProps {
  /** ISO time the preview expires; a countdown is shown and Confirm is disabled once it passes (COM-UX-3). */
  readonly expiresAt?: string
  /** The exact amount, e.g. "Pay USD 23.00": the button always reads the amount charged. */
  readonly confirmLabel: string
  readonly disabled?: boolean
  readonly busy?: boolean
  readonly onConfirm: () => void
  readonly onRefresh: () => void
  /** Announced when the amount changed after a refresh. */
  readonly changedNotice?: string
  readonly children: ReactNode
}

export function PreviewConfirm({ expiresAt, confirmLabel, disabled, busy, onConfirm, onRefresh, changedNotice, children }: PreviewConfirmProps) {
  const t = useMsg()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!expiresAt) return
    const h = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(h)
  }, [expiresAt])
  const left = expiresAt ? Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000)) : undefined
  const expired = left === 0
  return (
    <div className="space-y-3">
      {children}
      {changedNotice && <p role="alert" aria-live="assertive" className="alert alert-warning alert-soft">{changedNotice}</p>}
      {left !== undefined && <p className="text-sm text-aura-muted">{expired ? t('preview.expired') : t('preview.expiresIn', { s: left })}</p>}
      <div className="flex gap-2">
        {expired ? (
          <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" onClick={onRefresh}>{t('preview.refresh')}</button>
        ) : (
          <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" disabled={disabled || busy} onClick={onConfirm}>{confirmLabel}</button>
        )}
      </div>
    </div>
  )
}
