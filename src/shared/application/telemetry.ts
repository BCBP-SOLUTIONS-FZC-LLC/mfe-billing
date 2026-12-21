// What both remotes report about themselves, in use-case terms (Frontend Architecture Constitution:
// presentation and application never touch a metrics SDK). The infrastructure layer implements it with the
// platform SDK's Tier 3 metrics; each remote's App wires its implementation once, before anything renders.
// Until then, and in a test that does not wire one, every call is a no-op, so a component never needs to know
// whether telemetry exists. This file holds only what both remotes report; each remote's own port extends it
// (`tenant/application/telemetry`, `operator/application/telemetry`), so one remote's vocabulary is never in
// the other's bundle.

/** `success`; `failure`: the system said no for a reason (a 4xx); `error`: a fault or an unknown end (5xx, no response, a timeout). */
export type Outcome = 'success' | 'failure' | 'error'
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface SharedTelemetry {
  /** An API call finished (retries included). `source` is the service that answered. */
  apiCallFinished(e: { source: string; method: HttpMethod; outcome: Outcome; seconds: number }): void
}

export const noTelemetry: SharedTelemetry = { apiCallFinished: () => undefined }

let current: SharedTelemetry = noTelemetry
/** The composition root (each remote's App) calls this once with its remote's implementation. */
export const setTelemetry = (t: SharedTelemetry): void => { current = t }
/** What shared code uses. A remote reads its own, wider port with `telemetry<TenantTelemetry>()`. */
export const telemetry = <T extends object = SharedTelemetry>(): T => current as T

/** The outcome of a failed call or write by its HTTP status: a refusal for a reason is `failure`, a fault (5xx, no response) is `error`. */
export const failureOutcome = (status: number): 'failure' | 'error' => (status === 0 || status >= 500 ? 'error' : 'failure')
