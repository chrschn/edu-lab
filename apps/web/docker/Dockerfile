# The EDU Lab web frontend served by unprivileged Nginx.
#
# Build (from the repository root): podman build -f apps/web/docker/Dockerfile -t edu-lab-web .
# Run: see docs/deployment.md.
# Pass `--build-arg BASE_IMAGE=...` or `--build-arg NGINX_IMAGE=...` in release pipelines to pin
# exact image manifest digests.
ARG BASE_IMAGE=docker.io/library/node:24-trixie-slim
ARG NGINX_IMAGE=docker.io/nginxinc/nginx-unprivileged:1.27-alpine

FROM ${BASE_IMAGE} AS build
WORKDIR /repo
RUN npm install --global --ignore-scripts pnpm@12.21.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/protocol/package.json packages/protocol/
COPY packages/i18n/package.json packages/i18n/
COPY packages/blocks/package.json packages/blocks/
COPY packages/core_ast/package.json packages/core_ast/
COPY packages/platforms/package.json packages/platforms/
COPY packages/extensions_pxt/package.json packages/extensions_pxt/
COPY packages/simulator/package.json packages/simulator/
COPY packages/hardware_web/package.json packages/hardware_web/
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile --ignore-scripts --filter '@edulab/web...'

COPY packages/protocol packages/protocol
COPY packages/i18n packages/i18n
COPY packages/blocks packages/blocks
COPY packages/core_ast packages/core_ast
COPY packages/platforms packages/platforms
COPY packages/extensions_pxt packages/extensions_pxt
COPY packages/simulator packages/simulator
COPY packages/hardware_web packages/hardware_web
COPY LICENSE NOTICE THIRD_PARTY_NOTICES.md ./
COPY docs/legal docs/legal
COPY config/platforms.json config/features.json config/
COPY apps/web apps/web

RUN pnpm --filter @edulab/web run build

FROM ${NGINX_IMAGE}
COPY apps/web/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY apps/web/docker/nginx_security_headers.conf /etc/nginx/snippets/edu-lab-security-headers.conf
COPY --chmod=0755 apps/web/docker/15-edulab-realip.sh /docker-entrypoint.d/15-edulab-realip.sh
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
