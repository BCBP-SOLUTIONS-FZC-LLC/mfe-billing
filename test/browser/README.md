# Browser suite (Playwright + axe-core)

The real `billing` (tenant) and `billing-operator` remotes, as production builds of the dev harness pages
(`dev/harness.tsx`, `dev/harness-operator.tsx`: SDK test platform, mock signed-in session), against
`dev/mock-commercial`, in Chromium, Firefox and WebKit.

    npm run test:browser:install     # once: chromium firefox webkit
    npm run test:browser             # builds both harness pages, then playwright test
    npx playwright test --project=chromium

`test/browser/build.mjs` runs `BILLING_HARNESS=1 BUILD_TARGET=<t> rsbuild build --environment harness` for each target and
moves the result to `dist/harness-tenant` and `dist/harness-operator` (only the `harness` environment is built, so
`dist/tenant` and `dist/operator` and the bundle-isolation check are untouched). `server.mjs` serves them
(`/t/...` tenant, `/operator/...` operator, SPA fallback for extension-less paths, 404 for missing assets), proxies `/api/*`
to a mock it starts as a child, and restarts that mock on `GET /__test/reset` (every test does this first, so mock
state never leaks between tests). `GET /__test/state` lists the `/api` requests since the reset.

Ports: server 5313, mock 5314 (override with `PORT` / `MOCK_PORT`; keep `playwright.config.ts` in step).

Covered: every tenant page loads with no page/console error or failed request and shows its heading; axe WCAG 2.1 A/AA
(light and dark `data-theme`) on every tenant and operator page; 360px no horizontal scroll; deep-route reload; the
buy-seats journey (`?buy=2`, preview, Pay, processing, activating, done, never a pay-again button; about 12 s because the mock
confirms after 6 s and activates after 10 s); fault modes (past-due, cancelled, read-only, read-only workspace, token-packs-off,
not-metered, no-entitlements); the tenant bundle never requests `/api/v1/operator/` and the operator never `/api/v1/tenants/`.

axe runs only WCAG 2.1 A/AA rules, and skips the harness toolbar. One rule is skipped on the operator tenant pages
(`aria-required-children` on `TenantShell`'s `role="tablist"` nav of links; see `operator.spec.ts`).
`rstest` does not pick these files up (its include is `test/{unit,integration,contract,e2e}/**/*.test.*`).
