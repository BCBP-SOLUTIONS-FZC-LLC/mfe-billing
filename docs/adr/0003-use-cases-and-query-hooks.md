# ADR 0003: use cases for orchestration; query hooks stay

Status: accepted (implementation open: roadmap phase 2)

**Context.** The constitution has presentation call use cases (`XUseCase.execute()`), and use cases call repositories. Today `application/` holds the repository ports (`ports.ts`) and presentation calls them through TanStack Query hooks. Most of that is a plain read or a one-call write, where a use case would only forward. But some flows keep real orchestration in components: the purchase tracker follows a purchase, then waits for activation against the spec's rule; change plan and cancel preview, then confirm with one idempotency key, and handle a stale preview; the operator write dialog turns a failure into one of three outcomes and never resends.

**Decision.** Introduce use-case classes (`execute()`, injected repositories, no React) for the flows with orchestration, one per PR, each tested without React. Query hooks stay as the React adapter: they call a use case where one exists, and a repository port where it would only forward. This keeps the constitution's rule (presentation does not orchestrate business logic) without a hundred pass-through classes.

**Consequences.** The use-case layer grows by need. Until a flow is moved, its orchestration is covered by its component tests. Deviation from "every operation is a use case" is accepted here.
