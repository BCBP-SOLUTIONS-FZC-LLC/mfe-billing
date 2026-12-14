#!/usr/bin/env bash
# Extracts the RELEASE_TAG section from CHANGELOG.md and appends both images' metadata.
# Needs digest-tenant.txt and digest-operator.txt (written by the docker jobs).
set -euo pipefail

: "${RELEASE_TAG:?RELEASE_TAG is required}"
: "${IMAGE_PREFIX:?IMAGE_PREFIX is required}"

VERSION="${RELEASE_TAG#v}"
awk "/^## \\[${VERSION}\\]/{found=1; next} /^## \\[/{if(found) exit} found{print}" CHANGELOG.md \
  | sed -e 's/^[[:space:]]*$//' > release-notes.md

if [ ! -s release-notes.md ]; then
  echo "::error file=CHANGELOG.md::Missing entry for ${VERSION}"
  exit 1
fi

{
  cat release-notes.md
  echo ""
  echo "---"
  for target in tenant operator; do
    digest=$(cat "digest-${target}.txt")
    echo "**${target} image:** \`${IMAGE_PREFIX}-${target}:${VERSION}\` — digest \`${digest}\`"
  done
} > release-notes.md.tmp
mv release-notes.md.tmp release-notes.md
