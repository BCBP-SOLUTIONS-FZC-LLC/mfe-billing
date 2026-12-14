#!/usr/bin/env bash
# OWASP Dependency-Check for the remote's npm dependencies (package-lock.json).
#
# The CLI release is downloaded at a pinned version and checked against a pinned
# SHA-256 before it runs (same version and checksum as commercial-billing and mfe-workflow-designer).
# Blocks on CVSS >= 7.0. Production dependencies only. Suppressions only through
# config/dependency-check-suppressions.xml (reason, owner, expiry).
#
# Needs NVD_API_KEY: without it the NVD download takes hours, so the script
# fails by design. Needs java in PATH.
#
# Usage: NVD_API_KEY=<key> [DEPCHECK_HOME=<dir>] bash .github/scripts/dependency-check.sh
set -euo pipefail

VERSION="12.1.3"
SHA256="c79149ab46ce24b2c69d4734caa1afa4e62f128eec719733bb8f0eb406bdd0d6"
URL="https://github.com/dependency-check/DependencyCheck/releases/download/v${VERSION}/dependency-check-${VERSION}-release.zip"
CVSS_FAIL="${CVSS_FAIL:-7.0}"

if [ -z "${NVD_API_KEY:-}" ]; then
  echo "::error title=Dependency-Check::secret NVD_API_KEY is not set, so dependency-check cannot download the NVD data in reasonable time"
  exit 1
fi

home="${DEPCHECK_HOME:-${RUNNER_TEMP:-/tmp}/dependency-check}"
mkdir -p "$home"
zip="$home/dc.zip"
if [ ! -x "$home/dependency-check/bin/dependency-check.sh" ]; then
  curl -fsSL --retry 3 -o "$zip" "$URL"
  echo "${SHA256}  ${zip}" | sha256sum -c -
  unzip -q -o "$zip" -d "$home"
fi

mkdir -p target
exec "$home/dependency-check/bin/dependency-check.sh" \
  --project mfe-billing \
  --scan package-lock.json \
  --nodePackageSkipDevDependencies \
  --nodeAuditSkipDevDependencies \
  --failOnCVSS "$CVSS_FAIL" \
  --suppression config/dependency-check-suppressions.xml \
  --nvdApiKey "$NVD_API_KEY" \
  --nvdApiDelay 1000 \
  --nvdMaxRetryCount 10 \
  --disableOssIndex \
  --data "$home/data" \
  --format HTML --format JSON \
  --out target
