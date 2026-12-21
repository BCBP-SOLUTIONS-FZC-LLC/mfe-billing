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

export type Attrs = Readonly<Record<string, string | number | boolean>>
export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

/** A span the caller ends itself (one that outlives a function call, such as a purchase being tracked). */
export interface SpanHandle {
  setAttribute(key: string, value: string | number | boolean): void
  recordError(e: unknown): void
  end(): void
}

export interface SharedTelemetry {
  /** An API call finished (retries included). `source` is the service that answered. */
  apiCallFinished(e: { source: string; method: HttpMethod; outcome: Outcome; seconds: number }): void
  /**
   * A structured log record. `attrs` carries bounded facts only (a kind, an action, a status, an error code): never a
   * tenant, user, purchase or invoice id, a URL or a typed value. The SDK redacts what is sensitive and decides whether it is sent.
   */
  log(level: LogLevel, message: string, attrs?: Attrs & { error?: unknown }): void
  /** Runs `fn` in a span that ends when it settles; a thrown error is recorded on the span and rethrown. */
  span<T>(name: string, fn: () => T | Promise<T>, attrs?: Attrs): Promise<T>
  /** Starts a span the caller must end. */
  startSpan(name: string, attrs?: Attrs): SpanHandle
}

const noSpan: SpanHandle = { setAttribute: () => undefined, recordError: () => undefined, end: () => undefined }
export const noTelemetry: SharedTelemetry = {
  apiCallFinished: () => undefined,
  log: () => undefined,
  span: async (_name, fn) => fn(),
  startSpan: () => noSpan,
}

let current: SharedTelemetry = noTelemetry
/** The composition root (each remote's App) calls this once with its remote's implementation. */
export const setTelemetry = (t: SharedTelemetry): void => { current = t }
/** What shared code uses. A remote reads its own, wider port with `telemetry<TenantTelemetry>()`. */
export const telemetry = <T extends object = SharedTelemetry>(): T => current as T

/** The outcome of a failed call or write by its HTTP status: a refusal for a reason is `failure`, a fault (5xx, no response) is `error`. */
export const failureOutcome = (status: number): 'failure' | 'error' => (status === 0 || status >= 500 ? 'error' : 'failure')
