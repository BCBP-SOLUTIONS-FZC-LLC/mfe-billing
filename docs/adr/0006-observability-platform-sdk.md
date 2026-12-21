# ADR 0006: observability through the platform SDK; the shell owns the provider

Status: accepted

**Context.** The constitution requires OpenTelemetry, correlation ids, structured logging, error boundaries, distributed tracing and a `TelemetryProvider` at bootstrap.

**Decision.** The platform SDK provides all of it: tracing and correlation ids on every `ApiClient` call, structured logging, metrics and the OTLP export (consent-gated), initialised by web-shell. A remote does not create a provider of its own. Each route is inside an `MFEErrorBoundary`. Metrics are Tier 3 under the Enterprise Platform Observability Standard (`docs/observability/metrics.md`), recorded through ports in `application/telemetry` (shared for API calls; `tenant` for purchases; `operator` for writes), implemented in each layer's `infrastructure/telemetry`, and wired once in each remote's `App`. Each remote defines only its own metrics, so the other remote's vocabulary never enters its bundle (`bundle-isolation` checks it). No tenant, user or purchase id is a label.

**Consequences.** Standalone pages export nothing, by design. A new metric is added to the code, the inventory table and, if shared, to observability governance first; CI fails when they differ.
