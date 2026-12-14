import { useEffect, useRef, type ReactNode } from 'react'
import { useMsg } from '../../lib/i18n'

/** A modal dialog (native <dialog>: focus trap and Escape for free); focus returns to the opener on close. */
export function Dialog({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const t = useMsg()
  const ref = useRef<HTMLDialogElement>(null)
  const opener = useRef<Element | null>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      opener.current = document.activeElement
      if (typeof d.showModal === 'function') d.showModal()
      else d.setAttribute('open', '')
    }
    if (!open && d.open) {
      d.close()
      ;(opener.current as HTMLElement | null)?.focus?.()
    }
  }, [open])
  return (
    <dialog ref={ref} className="modal" aria-labelledby="dialog-title" onClose={onClose} onCancel={onClose}>
      <div className="modal-box max-w-xl space-y-4">
        <h2 id="dialog-title" className="text-lg font-semibold">{title}</h2>
        {open && children}
        <div className="modal-action">
          <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={onClose}>{t('common.close')}</button>
        </div>
      </div>
    </dialog>
  )
}
