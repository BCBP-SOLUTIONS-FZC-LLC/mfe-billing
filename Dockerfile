# One image per remote: docker build --build-arg BUILD_TARGET=tenant|operator
# The tenant image must never contain operator code (LLD §4.3): each target builds only its own dist,
# and `npm run build` is NOT used here (it builds both). CI runs the bundle-isolation check on the result.
# Pin base images to SHA digests (same digests as mfe-admin).
FROM node:26-bookworm@sha256:b355f0cc26c413eda7a4e04be3d14a992b5aa37ee2a5d772f626f01f77c47255 AS builder

WORKDIR /app

COPY package.json package-lock.json .npmrc ./
# @bcbp-solutions-fzc-llc/* comes from GitHub Packages. The token is a BuildKit secret
# (docker build --secret id=npm_token,env=NODE_AUTH_TOKEN), so it never lands in a layer.
RUN --mount=type=secret,id=npm_token,required=true \
    NODE_AUTH_TOKEN="$(cat /run/secrets/npm_token)" npm ci --no-audit --no-fund

COPY . .

ARG BUILD_TARGET
ARG BUILD_VERSION=dev
ARG SOURCE_DATE_EPOCH=0
ENV SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH}
# Fail early on a missing or unknown target instead of building the wrong remote.
RUN test "${BUILD_TARGET}" = "tenant" -o "${BUILD_TARGET}" = "operator"
RUN npm run build:${BUILD_TARGET} && find dist -name '*.map' -delete

FROM nginxinc/nginx-unprivileged:1.31-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e

ARG BUILD_TARGET
ARG BUILD_VERSION=dev
ENV BUILD_VERSION=${BUILD_VERSION}

LABEL org.opencontainers.image.title="mfe-billing-${BUILD_TARGET}" \
      org.opencontainers.image.source="https://github.com/BCBP-SOLUTIONS-FZC-LLC/mfe-billing" \
      org.opencontainers.image.vendor="BCBP Solutions FZC LLC" \
      org.opencontainers.image.revision="${BUILD_VERSION}"

USER 0
# The base image ships nginx's welcome page. A remote has no document of its own, so a path with no file must be a 404
# (smoke: "missing things are errors, never an app page"), not that page. One RUN: hadolint DL3059.
# hadolint ignore=DL3017,DL3018
RUN apk upgrade --no-cache && rm -f /usr/share/nginx/html/index.html /usr/share/nginx/html/50x.html

COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY nginx/security-headers.conf nginx/document-headers.conf /etc/nginx/
# 101 is the nginx user in nginxinc/nginx-unprivileged. A name fails Hadolint DL3066.
COPY --from=builder --chown=101:101 /app/dist/${BUILD_TARGET} /usr/share/nginx/html

EXPOSE 8080

USER 101
