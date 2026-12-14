#!/usr/bin/env bash
# Writes the image's SLSA provenance to provenance.<target>.slsa.json (BuildKit attestation manifest in the image index).
set -euo pipefail

: "${IMAGE_NAME:?IMAGE_NAME is required}"
: "${IMAGE_DIGEST:?IMAGE_DIGEST is required}"
: "${BUILD_TARGET:?BUILD_TARGET is required}"

OUT="provenance.${BUILD_TARGET}.slsa.json"
IMAGE_REF="${IMAGE_NAME}@${IMAGE_DIGEST}"

if ! docker buildx imagetools inspect "${IMAGE_REF}" --format '{{ json .Provenance }}' \
  | jq -e 'if has("SLSA") then .SLSA else (to_entries | first | .value.SLSA) end | select(type == "object" and length > 0)' \
  > "${OUT}"; then
  rm -f "${OUT}"
  echo "::error title=Provenance export::SLSA provenance attestation not found on ${IMAGE_REF}"
  exit 1
fi
echo "  ✔  exported SLSA provenance to ${OUT}"
