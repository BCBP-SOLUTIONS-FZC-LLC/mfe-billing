# ADR 0009: use platform-reactcommon (the SDK); keep only what it does not provide

Status: accepted

**Context.** The constitution has shared platform libraries own the shared concerns, and domain code own domain rules. mfe-billing must not carry its own copy of anything `@bcbp-solutions-fzc-llc/frontend-sdk` already does. An audit on 2026-12-21 compared every helper in `src/shared` with the SDK's subpaths (`i18n`, `problem`, `http`, `nav`, `security`, `storage`, `react`, `metrics`, `logging`).

**Duplicated, now removed.** About 20 sites formatted dates and numbers with `toLocaleDateString`, `toLocaleString`, `toLocaleTimeString` and `new Intl.NumberFormat()`, and `shared/domain/money.ts` built its own currency formatter, though the SDK has `formatDate`, `formatNumber` and `formatMoney` (and the LLD said to use them). They now go through `shared/presentation/format.ts` (`useFormat`), which calls the SDK formatters and subscribes to the SDK locale. The one thing it adds is the division by 10^minor digits, because amounts here are integer minor units and the SDK formats a major-unit number. The domain keeps `minorDigits`, a rule the SDK does not expose; its `Intl` fallback for a currency it does not list is the only allowed use, and the test names it.

**Compared and kept, because the SDK does not provide it.**

| Billing code | SDK counterpart | Why it stays |
|---|---|---|
| `infrastructure/api/problem.ts` (`toAppError`) | `ProblemError`, `NetworkError`, `TimeoutError`, `AbortedError` | It uses them. It maps three services' spellings of the same error (and IAM's own) into one `AppError` code vocabulary; the SDK does not know Billing, Entitlements or Usage |
| `lib/errorMessage.ts` | `problemMessage` | `problemMessage` is for the shell's `platform` problem types (gateway denies). Billing's catalogue is per error code and context (`errors.<CODE>.<context>`) |
| `domain/hosted.ts`, `lib/hostedRedirect.ts` | `isSafeRedirect`, `navigate` (`nav`) | `isSafeRedirect` accepts only the page's own origin. A provider page is another origin, so this is an https allow-list of hosts (no credentials, no port), tested as the only location sink |
| `domain/idempotency.ts` | `RequestOptions.idempotencyKey` | The SDK sends the key but never generates one; the key's lifetime (one per intent, reused on retry, new for new input) is Billing's rule |
| `lib/polling.ts` | none | The SDK has no polling helper |
| `application/sessionStore` + `infrastructure/storage/sessionStore` | `storage()` | A port over it (ADR 0002); nothing reimplemented |
| `application/telemetry` + `infrastructure/telemetry` | `getServiceMeter` | A port over it (ADR 0006) |
| `shared/lib/i18n.tsx` | `useT`, `registerNamespace` | A thin `useMsg` over `useT` for the namespace |
| `makeHttp` (`infrastructure/api/scope.ts`) | `createApiClient` | Wraps it for error mapping, the idempotency-key option and the call metric; the SDK still does auth, retries, tracing and correlation |
| Permissions, read-only, step-up, session, sign-out | `useHasPermission`, `useReadOnly`, `useStepUp`, `useSessionContext`, `useSignOut` | Used directly; there is no role table in the repo |

**Decision.** Keep using the SDK for everything it covers and add to the repo only what the table says it must. `test/unit/architecture/rules.test.ts` ("the platform SDK is used, not reimplemented") fails on `Intl` or `toLocale*String` for display, a second i18n library, `fetch` or another HTTP library, a role table, and a reimplementation of the online state, HTML sanitising or Trusted Types.

**Consequences.** A locale change formats every date, number and amount the same way as the shell. When the SDK gains one of the "none" items (polling, key generation), replace ours in the same change. The SDK version in `package.json` is alpha.12; the audit read the installed alpha.11 and the dashboard's rules for alpha.12 (no relevant new export is known).
