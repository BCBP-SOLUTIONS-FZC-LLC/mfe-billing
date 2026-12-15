import { useState } from 'react'
import { useOptionalTenant } from '../features/tenant'
import { ActionDialog, type ActionDialogProps } from './ActionDialog'

/** A button that opens an ActionDialog. Disabled (not hidden) when the tenant could not be identified. */
export function ActionButton<R>({ label, variant = 'outline', disabled, ...dialog }: Omit<ActionDialogProps<R>, 'open' | 'onClose'> & { label: string; variant?: 'primary' | 'outline' | 'error'; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const ctx = useOptionalTenant()
  const off = disabled || (!dialog.platform && ctx !== undefined && !ctx.writesEnabled)
  return (
    <>
      <button type="button" className={`btn btn-sm btn-${variant}`} disabled={off} onClick={() => setOpen(true)}>{label}</button>
      <ActionDialog {...(dialog as ActionDialogProps<R>)} open={open} onClose={() => setOpen(false)} />
    </>
  )
}
