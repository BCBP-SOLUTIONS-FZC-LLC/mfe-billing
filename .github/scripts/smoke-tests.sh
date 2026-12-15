#!/usr/bin/env bash
# Image size + HTTP startup gate for one CI-built image. IMAGE and BUILD_TARGET (tenant|operator) are required.
#   IMAGE=mfe-billing-tenant:ci BUILD_TARGET=tenant bash .github/scripts/smoke-tests.sh
set -euo pipefail

: "${IMAGE:?IMAGE is required}"
: "${BUILD_TARGET:?BUILD_TARGET is required (tenant|operator)}"
MAX_MB="${MAX_MB:-120}"
PORT="${PORT:-18080}"
CID=""
trap '[ -z "${CID}" ] || docker rm -f "${CID}" >/dev/null 2>&1 || true' EXIT

size=$(docker image inspect "${IMAGE}" --format='{{.Size}}')
mb=$((size / 1024 / 1024))
echo "Image size: ${mb} MB (limit ${MAX_MB} MB)"
[ "${mb}" -le "${MAX_MB}" ] || { echo "::error file=Dockerfile::Image is ${mb} MB, over ${MAX_MB} MB: check COPY for node_modules or .git"; exit 1; }

CID=$(docker run -d --rm -p "127.0.0.1:${PORT}:8080" "${IMAGE}")
for _ in $(seq 1 30); do curl -sf "http://127.0.0.1:${PORT}/healthz" | grep -q ok && break; sleep 1; done
curl -sf "http://127.0.0.1:${PORT}/healthz" | grep -q ok || { echo "::error::no /healthz in 30 s"; docker logs "${CID}" || true; exit 1; }

headers=$(curl -sI "http://127.0.0.1:${PORT}/remoteEntry.js")
echo "${headers}" | head -1 | grep -q 200 || { echo "::error::remoteEntry.js was not served"; exit 1; }
echo "${headers}" | grep -qi '^access-control-allow-origin: \*' || { echo "::error::remoteEntry.js has no CORS header (the shell loads it with crossorigin)"; exit 1; }
echo "${headers}" | grep -qi '^cache-control: no-cache' || { echo "::error::remoteEntry.js must revalidate"; exit 1; }

curl -s "http://127.0.0.1:${PORT}/remoteEntry.js" | head -c 80 | grep -q "__platform_mfe_" || { echo "::error::the container global __platform_mfe_<name> is not defined first"; exit 1; }

# An unknown file is a 404, never the SPA page; a remote has no document of its own.
code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/nope.js")
[ "${code}" = "404" ] || { echo "::error::a missing script answered ${code}, not 404"; exit 1; }

# A remote has no document: the base image's welcome page must be gone, so a path with no file is a 404, not a page.
code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/")
[ "${code}" = "404" ] || { echo "::error::GET / answered ${code}, not 404 (the nginx welcome page is still in the image?)"; exit 1; }

maps=$(docker exec "${CID}" sh -c 'find /usr/share/nginx/html -name "*.map" | wc -l')
[ "${maps}" = "0" ] || { echo "::error::source maps are in the image"; exit 1; }

# Isolation, checked on what is actually served.
if [ "${BUILD_TARGET}" = "tenant" ]; then forbid='/v1/operator/'; else forbid='/v1/tenants/'; fi
hits=$(docker exec "${CID}" sh -c "grep -rl '${forbid}' /usr/share/nginx/html | wc -l")
[ "${hits}" = "0" ] || { echo "::error::the ${BUILD_TARGET} image contains ${forbid}"; exit 1; }
echo "smoke ok: ${BUILD_TARGET}"
