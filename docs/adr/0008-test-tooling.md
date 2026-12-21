# ADR 0008: rstest, React Testing Library, Playwright with axe

Status: accepted (deviation: rstest instead of Vitest)

**Context.** The constitution names Vitest. The workspace toolchain, shared with the other remotes, is Rsbuild with rstest.

**Decision.** Unit, integration and contract tests run on rstest (same API shape as Vitest), with React Testing Library for components and the SDK's `createTestPlatform` and `mockApi` for the platform. Coverage is gated at 95% overall and every domain file above 90%. Playwright runs the browser journeys and axe (WCAG 2.1 A/AA) in Chromium and WebKit, in light and dark; a CI job gates the image push. Contract tests check the pinned Swagger files and every adapter against the generated types.

**Consequences.** One runner for the repo. If the workspace moves to Vitest, the tests need only their import line changed.
