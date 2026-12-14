#!/usr/bin/env bash
# Appends the published image digest and tags to the GitHub Actions step summary.
set -euo pipefail

: "${IMAGE_DIGEST:?IMAGE_DIGEST is required}"
: "${IMAGE_TAGS:?IMAGE_TAGS is required}"
: "${IMAGE_LABEL:=image}"

{
  echo "### Published ${IMAGE_LABEL}"
  echo "**Digest:** \`${IMAGE_DIGEST}\`"
  echo "**Tags:**"
  echo "${IMAGE_TAGS}" | tr ',' '\n' | sed 's/^/- `/' | sed 's/$/ `/'
} >> "$GITHUB_STEP_SUMMARY"
