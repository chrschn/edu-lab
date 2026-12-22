# The EDU Lab API server.
#
# Build (from the repository root): podman build -f apps/api/docker/Dockerfile -t edu-lab-api .
# Run: see docs/deployment.md (requires PostgreSQL and an isolated compiler worker in production).
# Pass `--build-arg BASE_IMAGE=docker.io/library/node:24-trixie-slim@sha256:<digest>` in release
# pipelines to pin the exact base-image manifest digest.
ARG BASE_IMAGE=docker.io/library/node:24-trixie-slim

FROM ${BASE_IMAGE} AS geoip
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates curl && \
    rm -rf /var/lib/apt/lists/*
COPY apps/api/scripts/fetch_geoip_db.sh /tmp/fetch_geoip_db.sh
RUN bash /tmp/fetch_geoip_db.sh /tmp/user-country.mmdb

FROM ${BASE_IMAGE}
# Debian security fixes newer than the base image plus tini to reap child processes cleanly.
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends tini && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /repo
RUN npm install --global --ignore-scripts pnpm@12.21.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/protocol/package.json packages/protocol/
COPY packages/i18n/package.json packages/i18n/
COPY packages/blocks/package.json packages/blocks/
COPY packages/core_ast/package.json packages/core_ast/
COPY packages/platforms/package.json packages/platforms/
COPY apps/compiler_workers/package.json apps/compiler_workers/
COPY apps/api/package.json apps/api/

# Install devDependencies too because the API starts via `tsx`.
RUN pnpm install --frozen-lockfile --ignore-scripts --filter '@edulab/api...'

COPY packages/protocol packages/protocol
COPY packages/i18n packages/i18n
COPY packages/blocks packages/blocks
COPY packages/core_ast packages/core_ast
COPY packages/platforms packages/platforms
COPY apps/compiler_workers/src apps/compiler_workers/src
COPY apps/compiler_workers/resources/micropython apps/compiler_workers/resources/micropython
COPY apps/api apps/api
COPY --from=geoip /tmp/user-country.mmdb apps/api/resources/geoip/user-country.mmdb
COPY config/platforms.json config/chat.json config/

# Remove npm/npx since the runtime container only executes the API server.
# Pre-create /data/geoip owned by UID 1000 so the mounted named volume is writable rootlessly.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx && \
    chown -R root:root /repo && chmod -R a+rX,go-w /repo && \
    mkdir -p /data/geoip && chown 1000:1000 /data/geoip

ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 UV_THREADPOOL_SIZE=8
WORKDIR /repo/apps/api
USER 1000:1000
EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/repo/node_modules/.bin/tsx", "src/server.ts"]
