// Every operator write opens this dialog (COM-UX-14, LLD §9.3): tenant name and slug, a before/after
// summary, a reason (10–1000), "recorded with your name", one Idempotency-Key per dialog, a step-up hook,
// and an outcome that is never resent automatically.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useBeforeAuthRedirect, useStepUp } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useMsg } from '../../../shared/lib/i18n'
import { sessionStore } from '../../../shared/application/sessionStore'
import { failureOutcome } from '../../../shared/application/telemetry'
import { operatorTelemetry, type OperatorAction } from '../../application/telemetry'
import { Dialog } from '../../../shared/presentation/components/Dialog'
import { ProblemPanel } from '../../../shared/presentation/components/ProblemPanel'
import { intentKeys, type IdempotencyKey } from '../../../shared/domain/idempotency'
import { isApiFailure, isUnknownOutcome, type AppError } from '../../../shared/domain/errors'
import { REASON_MAX, requiresStepUp, validReason } from '../../domain/rules'
import { useOptionalTenant } from '../features/tenant'

export interface Field {
  readonly name: string
  readonly label: string
  readonly type?: 'text' | 'number' | 'select' | 'checkbox' | 'textarea' | 'datetime-local'
  readonly options?: readonly { value: string; label: string }[]
  readonly required?: boolean
  readonly initial?: string
  readonly hint?: string
}
export type Values = Readonly<Record<string, string>>

export interface ActionDialogProps<R> {
  /** Stable id used for the step-up policy, the draft key and the write metric, e.g. 'invoice.refund'. */
  readonly action: OperatorAction
  readonly title: string
  readonly open: boolean
  readonly onClose: () => void
  readonly fields: readonly Field[]
  readonly summary?: ReactNode
  readonly confirmLabel: (v: Values) => string
  /** Extra validation of the values (domain rule); returns a message key or undefined. */
  readonly validate?: (v: Values) => string | undefined
  /** Type this text to confirm (destructive actions). */
  readonly typedConfirm?: string
  readonly run: (v: Values, reason: string, key: IdempotencyKey) => Promise<R>
  readonly onDone?: (r: R) => void
  /** Whether the tenant is needed (O11–O15 are platform-wide). */
  readonly platform?: boolean
}

const drafts = () => sessionStore('billing-operator')
const UNKNOWN: AppError = { code: 'UNKNOWN', status: 0, fields: [], ext: {}, source: 'unknown' }

export function ActionDialog<R>(p: ActionDialogProps<R>) {
  const t = useMsg()
  const ctx = useOptionalTenant()
  const tenant = p.platform ? undefined : ctx
  const step = useStepUp()
  const draftKey = `draft:${p.action}`
  // A draft saved before a step-up redirect is restored once, then removed.
  const [restored] = useState(() => {
    const d = drafts().get<{ values: Values; reason: string }>(draftKey)
    if (d) drafts().remove(draftKey)
    return d
  })
  const [values, setValues] = useState<Values>(() => restored?.values ?? Object.fromEntries(p.fields.map((f) => [f.name, f.initial ?? (f.type === 'checkbox' ? 'false' : '')])))
  const [reason, setReason] = useState(restored?.reason ?? '')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<AppError | undefined>()
  const [done, setDone] = useState(false)
  const keys = useRef(intentKeys())
  const latest = useRef({ values, reason })
  useEffect(() => {
    latest.current = { values, reason }
  })
  useBeforeAuthRedirect(() => drafts().set(draftKey, latest.current))

  const invalid = p.validate?.(values)
  const writable = p.platform ? true : tenant?.writesEnabled === true
  const ready = writable && validReason(reason) && !invalid && (!p.typedConfirm || typed === p.typedConfirm) && p.fields.every((f) => !f.required || (f.type === 'checkbox' ? true : (values[f.name] ?? '').trim() !== ''))

  async function submit() {
    if (!ready || busy) return
    if (requiresStepUp(p.action) && step.needed) {
      // Save the draft, reauthenticate, restore, and the operator presses Save again.
      drafts().set(draftKey, { values, reason })
      await step.reauthenticate()
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      // Same input => same key, so an explicit "Try again" replays instead of acting twice.
      const key = keys.current.for(JSON.stringify([values, reason.trim()]))
      const r = await operatorTelemetry().span('billing.operator.write', () => p.run(values, reason.trim(), key), { action: p.action })
      operatorTelemetry().operatorWriteFinished({ action: p.action, outcome: 'success' })
      setDone(true)
      p.onDone?.(r)
    } catch (e) {
      const app = isApiFailure(e) ? e.app : UNKNOWN
      operatorTelemetry().operatorWriteFinished({ action: p.action, outcome: isUnknownOutcome(app) ? 'error' : failureOutcome(app.status), code: app.code })
      setError(app)
    } finally {
      setBusy(false)
    }
  }
  const close = () => { setDone(false); setError(undefined); setTyped(''); keys.current.reset(); p.onClose() }
  const unknown = error ? isUnknownOutcome(error) : false

  return (
    <Dialog title={p.title} open={p.open} onClose={close}>
      {done ? (
        <p role="status" className="alert alert-success alert-soft">{t('op.done')}</p>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          {tenant && !p.platform && <p className="text-sm" data-testid="dialog-tenant">{t('op.tenant')}: <strong>{tenant.tenant?.name ?? tenant.tenantId}</strong> {tenant.tenant?.slug && <code>{tenant.tenant.slug}</code>}</p>}
          {!writable && !p.platform && <p role="alert" className="alert alert-warning alert-soft">{t('op.writesDisabled')}</p>}
          {p.summary}
          {p.fields.map((f) => (
            <label key={f.name} className="flex flex-col gap-1.5 text-sm font-medium text-aura-text">
              <span className="text-sm font-medium text-aura-text">{f.label}</span>
              {f.type === 'select' ? (
                <select className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" value={values[f.name] ?? ''} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}>{!f.initial && <option value="" />}{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
              ) : f.type === 'checkbox' ? (
                <input type="checkbox" className="checkbox" checked={values[f.name] === 'true'} onChange={(e) => setValues({ ...values, [f.name]: String(e.target.checked) })} />
              ) : f.type === 'textarea' ? (
                <textarea className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" value={values[f.name] ?? ''} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
              ) : (
                <input className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" type={f.type ?? 'text'} value={values[f.name] ?? ''} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
              )}
              {f.hint && <span className="text-sm text-aura-muted">{f.hint}</span>}
            </label>
          ))}
          <label className="flex flex-col gap-1.5 text-sm font-medium text-aura-text">
            <span className="text-sm font-medium text-aura-text">{t('op.reason')}</span>
            <textarea className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} aria-describedby="reason-count" />
            <span id="reason-count" className="text-sm">{t('op.reasonCount', { n: reason.trim().length, max: REASON_MAX })}</span>
          </label>
          {p.typedConfirm && <label className="flex flex-col gap-1.5 text-sm font-medium text-aura-text"><span className="text-sm font-medium text-aura-text">{t('op.typeToConfirm', { text: p.typedConfirm })}</span><input className="w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>}
          {invalid && <p role="alert" className="text-status-error text-sm">{t(invalid)}</p>}
          <p className="text-sm">{t('op.recorded')}</p>
          {error && (unknown ? <p role="alert" className="alert alert-warning">{t('op.unknownOutcome')}</p> : <ProblemPanel error={error} context="operator" />)}
          <button type="submit" className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none" disabled={!ready || busy}>{unknown ? t('op.tryAgain') : p.confirmLabel(values)}</button>
        </form>
      )}
    </Dialog>
  )
}

/** A select value typed as the contract's string-literal union: the dialog's select offers only valid options. */
export const asEnum = <T extends string>(v: string | undefined): T => v as T
