#!/usr/bin/env bash
# Builds BOTH remotes (npm run build: includes the bundle-isolation check) and packs each as a release asset.
# The container images are published separately by the docker job.
set -euo pipefail

: "${RELEASE_TAG:?RELEASE_TAG is required}"

echo "Building mfe-billing static bundles for ${RELEASE_TAG}"
npm ci --no-audit --no-fund
BUILD_VERSION="${RELEASE_TAG#v}" npm run build
# Source maps are not shipped.
find dist -name '*.map' -delete

: > release-asset.names
for target in tenant operator; do
  asset="mfe-billing-${target}_${RELEASE_TAG}_dist.tar.gz"
  tar -C "dist/${target}" -czf "${asset}" .
  sha256sum "${asset}" > "${asset}.sha256"
  echo "${asset}" >> release-asset.names
  # web-shell's manifest entry for this build (entry, version, ownerDomain, sha384 integrity).
  cp "dist/${target}/remote-manifest-entry.json" "mfe-billing-${target}_${RELEASE_TAG}_remote-manifest-entry.json"
  echo "  ✔  ${asset}"
  cat "dist/${target}/remote-manifest-entry.json"
done
