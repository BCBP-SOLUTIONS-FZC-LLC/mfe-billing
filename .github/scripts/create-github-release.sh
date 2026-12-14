#!/usr/bin/env bash
# Creates the GitHub release with both static bundles, both manifest entries, SBOMs and provenance attached.
set -euo pipefail

: "${RELEASE_TAG:?RELEASE_TAG is required}"
: "${GH_TOKEN:?GH_TOKEN is required}"

FILES=(release-notes.md)
for target in tenant operator; do
  for f in "mfe-billing-${target}_${RELEASE_TAG}_dist.tar.gz" "mfe-billing-${target}_${RELEASE_TAG}_dist.tar.gz.sha256" \
           "mfe-billing-${target}_${RELEASE_TAG}_remote-manifest-entry.json" "provenance.${target}.slsa.json" "sbom.${target}.cyclonedx.json"; do
    test -f "$f" || { echo "::error::Release asset missing: ${f}"; exit 1; }
    FILES+=("$f")
  done
done
test -f release-notes.md

sha256sum mfe-billing-*_dist.tar.gz mfe-billing-*_remote-manifest-entry.json > checksums.txt

PRERELEASE_FLAG=""
if echo "$RELEASE_TAG" | grep -q -- '-'; then PRERELEASE_FLAG="--prerelease"; fi

# shellcheck disable=SC2086
gh release create "$RELEASE_TAG" --title "$RELEASE_TAG" --notes-file release-notes.md \
  "${FILES[@]:1}" checksums.txt $PRERELEASE_FLAG
