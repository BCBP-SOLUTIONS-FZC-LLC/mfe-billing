## Description
Provide a clear description of the changes and why.

---

## Type of Change
- [ ] Bug fix
- [ ] New feature
- [ ] Refactor
- [ ] Documentation
- [ ] Test
- [ ] Breaking change (runtime contract, see VERSIONING.md)
- [ ] Contract change (`npm run contracts:pin`, diff read, `gen:api` run, generated types committed)
- [ ] Dependency update (platform packages: same version as web-shell)

---

## Testing
- [ ] `npm run typecheck`, `lint`, `arch-lint`, `test:ci` (coverage gate) and `build` (bundle isolation) pass locally
- [ ] `npm run budget` passes
- [ ] Manual check against the mock (`npm run dev:mock`), inside web-shell when the contract or navigation changed

---

## Checklist

### Code quality
- [ ] New behaviour is tested in the right layer, with the fake services (`test/fixtures/services.tsx`) where a port is involved
- [ ] Every new UI string is a key in the locale files; unused keys removed
- [ ] No debug logs, `console` calls or commented-out code
- [ ] `CHANGELOG.md` `[Unreleased]` updated when this PR changes `src/`, dependencies, the Dockerfile, nginx or `rsbuild.config.ts`
- [ ] Docs updated per CONTRIBUTING.md's documentation checklist

### Billing rules (LLD §1)
- [ ] No card data; payment is a redirect to an allow-listed https host only
- [ ] Actions come from `actions_available`, never from role or plan names
- [ ] One Idempotency-Key per intent, reused on retry; a changed intent gets a new key
- [ ] No client-side money maths; "paid" is never shown as "in force"
- [ ] Every control is disabled when the workspace is read-only (except Reactivate)

### Remote contract
- [ ] Containers `billing` / `billing-operator` and `./App` (no props) unchanged, or the break is in VERSIONING.md and the CHANGELOG
- [ ] Platform packages equal to web-shell's; the SDK is not bundled into the remote
- [ ] Tenant bundle holds no operator code (`bundle isolation: ok`)

### Security
- [ ] No secrets, tokens or `.env` values committed
- [ ] Browser storage only through the SDK's `storage('billing')` / `storage('billing-operator')`
- [ ] No environment-specific value compiled in: it comes from `/config/runtime.json`

---

## Related Issue
Closes #<issue-id>

---

## Deployment Notes
Anything operators or web-shell need when upgrading: manifest keys or shell version, platform packages, permissions, `runtime.json` keys, nginx paths.
