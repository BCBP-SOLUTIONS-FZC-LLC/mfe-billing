# Versioning

This repository builds **two deployed micro-frontend remotes**, not an npm library. `package.json` is `"private": true`. The versioned artifacts are two container images, `ghcr.io/bcbp-solutions-fzc-llc/mfe-billing-tenant` and `…/mfe-billing-operator`, and a `dist` tarball for each. Both are released together under one tag, because they share `src/shared` and one set of pinned service contracts. SemVer applies to the **runtime contract** with web-shell and the platform (LLD §4, `docs/handoff/web-shell-handoff.md`).

| Change | Version |
|---|---|
| Renaming a container (`billing`, `billing-operator`) or its global (`__platform_mfe_billing`, `__platform_mfe_billing-operator`); removing `./App` or adding a required prop; removing or renaming a route; changing `ownerDomain`; a permission the shell must grant is renamed or removed | **MAJOR** |
| A new route, screen, permission key the shell must grant, shared SDK subpath, or a service contract bump the deployed services must already satisfy | **MINOR** |
| Fixes and changes inside a screen with no contract effect | **PATCH** |

The contract, in full:

- **Containers:** `billing` (tenant) and `billing-operator`, each `remoteEntry.js`, `var __platform_mfe_<name>` defined synchronously, `exposes['./App']`, no props.
- **Routes:** tenant `/t/<slug>/billing/{,usage,seats,add-ons,invoices,history,upgrade}`; operator `/operator/billing/{tenants/:tenantId/{subscription,invoices,entitlements,add-ons,usage},shortfalls,reconciliation,price-book,certifications,reports}`.
- **Return URLs:** the tenant remote reads `?checkout=`, `?payment_method=`, `?reactivation=` (closed enums) and, for add-ons, a resume token from session storage.
- **Permissions the shell must grant:** `read:billing`, `download:invoices`, `manage:subscription`, `change:plan`, `cancel:subscription`, `manage:payment-method` (tenant); `read:platform`, `manage:platform` (operator).
- **Platform packages:** `webpack-preset`, `eslint-plugin` and `frontend-sdk` are equal, and never newer than web-shell's.
- **Service contracts:** the pinned Swagger files under `contracts/` (Billing, Entitlements, Usage & Metering). Re-pinning is a reviewed change: read the diff, regenerate types, add a CHANGELOG entry.
- **Release assets:** per target `mfe-billing-<target>_vX.Y.Z_dist.tar.gz`, `…_remote-manifest-entry.json` (`entry`, `version`, `ownerDomain`, sha384 `integrity`), plus `checksums.txt`, an SBOM and SLSA provenance for each image.

## Releasing

1. Move `[Unreleased]` in `CHANGELOG.md` under a new `## [X.Y.Z]` heading and set `package.json` `version`.
2. Tag `vX.Y.Z` (or `vX.Y.Z-rc.N` for a pre-release) on that commit and push the tag. `release.yml` validates, builds both bundles, builds, scans, signs and then tags both images, and publishes the GitHub release.
3. Put each remote's manifest entry (from the release assets) in the environment's manifest **after** the shell with the matching routes is deployed (handoff §4).

## Compatibility

| mfe-billing | Containers / manifest keys | Platform packages | Needs web-shell |
|---|---|---|---|
| *next* (`main`) | `billing`, `billing-operator` | `1.0.0-alpha.11` | a shell with WS-COM-1…10 (handoff doc), SDK alpha.11 |

See [CHANGELOG.md](CHANGELOG.md) for what each release changed.
