# Architecture Decision Records

Decisions behind mfe-billing's structure. The assessment against the Frontend Architecture Constitution 1.0 is [`../architecture/constitution-assessment.md`](../architecture/constitution-assessment.md).

| # | Decision | Status |
|---|---|---|
| [0001](0001-two-remotes-one-repo.md) | Two remotes from one repo; TanStack Query; no global store | Accepted (pending LLD §22.1) |
| [0002](0002-layered-structure-per-remote.md) | The constitution's layers once per remote, with a shared folder | Accepted |
| [0003](0003-use-cases-and-query-hooks.md) | Use cases for orchestration; query hooks stay | Accepted (implementation open) |
| [0004](0004-client-state-not-zustand.md) | No Zustand | Accepted (deviation) |
| [0005](0005-design-system-interim.md) | The shell's master CSS until `platform-design-system` exists | Accepted (interim) |
| [0006](0006-observability-platform-sdk.md) | Observability through the platform SDK; the shell owns the provider | Accepted |
| [0007](0007-localization-platform-sdk.md) | Localization through the platform SDK, not i18next | Accepted |
| [0008](0008-test-tooling.md) | rstest, React Testing Library, Playwright with axe | Accepted (deviation) |
| [0009](0009-use-the-sdk-do-not-reimplement.md) | Use platform-reactcommon (the SDK); keep only what it does not provide | Accepted |
