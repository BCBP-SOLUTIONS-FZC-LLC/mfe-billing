import type { ReactNode } from 'react'
import { useMsg } from '../../../shared/lib/i18n'
import { canAct } from '../../domain/rules'
import type { Action, Subscription } from '../../domain/types'
import { useReadOnly } from '../features/queries'

/** Renders children only if the server offered the action (COM-UX-1); disables them in read-only (COM-UX-12). */
export function ActionGate({ sub, action, children }: { sub: Subscription | undefined; action: Action; children: (p: { disabled: boolean; title?: string }) => ReactNode }) {
  const t = useMsg()
  const readOnly = useReadOnly()
  if (!sub?.actions.has(action)) return null
  const allowed = canAct(sub, action, readOnly)
  return <>{children(allowed ? { disabled: false } : { disabled: true, title: t('common.readOnlyTooltip') })}</>
}
