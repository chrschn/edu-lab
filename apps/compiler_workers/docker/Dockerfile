# The compiler worker: compiles C++ programs of the Calliope mini and the AVR boards in a container of its own.
#
# Build (from the repository root): podman build -f apps/compiler_workers/docker/Dockerfile -t edu-lab-compiler .
# Run: see "Compiler worker" in docs/architecture.md; it must not reach the internet or any secrets.
# Pass `--build-arg BASE_IMAGE=docker.io/library/node:24-trixie-slim@sha256:<digest>` in release
# pipelines to pin the exact base-image manifest digest.
ARG BASE_IMAGE=docker.io/library/node:24-trixie-slim

FROM ${BASE_IMAGE} AS build
WORKDIR /repo
RUN npm install --global --ignore-scripts pnpm@12.21.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/compiler_workers/package.json apps/compiler_workers/
COPY packages/protocol/package.json packages/protocol/
COPY packages/platforms/package.json packages/platforms/
RUN pnpm install --frozen-lockfile --ignore-scripts --filter '@edulab/compiler-workers...'
COPY packages/protocol packages/protocol
COPY packages/platforms packages/platforms
COPY apps/compiler_workers apps/compiler_workers
RUN pnpm --filter @edulab/compiler-workers run build:worker

FROM ${BASE_IMAGE} AS toolchain
RUN apt-get update && apt-get install -y --no-install-recommends bzip2 ca-certificates curl unzip zstd
# GCC 9.2.1 also built the Calliope's libraries; newer linkers reject their context switch.
RUN curl -fsSL -o /tmp/gcc.tar.bz2 \
      https://developer.arm.com/-/media/Files/downloads/gnu-rm/9-2019q4/gcc-arm-none-eabi-9-2019-q4-major-x86_64-linux.tar.bz2 && \
    echo "bcd840f839d5bf49279638e9f67890b2ef3a7c9c7a9b25271e83ec4ff41d177a  /tmp/gcc.tar.bz2" | sha256sum --check && \
    mkdir /opt/gcc && \
    tar --no-same-owner --no-same-permissions -xjf /tmp/gcc.tar.bz2 --strip-components=1 -C /opt/gcc && \
    rm -f /tmp/gcc.tar.bz2 && \
    # The compilers for the other cores and the documentation take most of the space.
    rm -rf /opt/gcc/share /opt/gcc/bin/*gdb* /opt/gcc/lib/gcc/arm-none-eabi/9.2.1/plugin && \
    find /opt/gcc -type d \( -name 'v7*' -o -name 'v8*' -o -name 'v5te' -o -name arm \) -path '*thumb*' -prune -exec rm -rf {} + && \
    chown -R root:root /opt/gcc && chmod -R go-w /opt/gcc
# The AVR toolchain of the Arduino AVR core 1.8.8, which the AVR libraries are built with.
RUN curl -fsSL -o /tmp/avr-gcc.tar.bz2 \
      https://downloads.arduino.cc/tools/avr-gcc-7.3.0-atmel3.6.1-arduino7-x86_64-pc-linux-gnu.tar.bz2 && \
    echo "bd8c37f6952a2130ac9ee32c53f6a660feb79bee8353c8e289eb60fdcefed91e  /tmp/avr-gcc.tar.bz2" | sha256sum --check && \
    mkdir /opt/avr-gcc && \
    tar --no-same-owner --no-same-permissions -xjf /tmp/avr-gcc.tar.bz2 --strip-components=1 -C /opt/avr-gcc && \
    rm -f /tmp/avr-gcc.tar.bz2 && \
    chown -R root:root /opt/avr-gcc && chmod -R go-w /opt/avr-gcc
# Fetch and pack the Calliope and AVR C++ library packs from their upstream sources.
COPY LICENSE /repo/LICENSE
COPY apps/compiler_workers/scripts /repo/apps/compiler_workers/scripts
COPY apps/compiler_workers/libraries /repo/apps/compiler_workers/libraries
RUN bash /repo/apps/compiler_workers/scripts/pack_calliope_sdk.sh /opt/gcc/bin && \
    bash /repo/apps/compiler_workers/scripts/pack_avr_sdk.sh all /opt/avr-gcc/bin

FROM ${BASE_IMAGE}
# Compilers drop privileges to UID/GID 1000 (node) so they cannot read /proc/<worker>/environ.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 ARM_GCC_BIN_DIR=/opt/gcc/bin AVR_GCC_BIN_DIR=/opt/avr-gcc/bin \
    COMPILER_TOOL_UID=1000 COMPILER_TOOL_GID=1000 COMPILER_TOOL_LIMITS=true
# Debian security fixes newer than the base image plus tini to reap orphaned compiler grandchildren;
# the worker never runs npm, so its bundled packages go.
RUN apt-get update && apt-get upgrade -y && \
    apt-get install -y --no-install-recommends tini && \
    rm -rf /var/lib/apt/lists/* && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
COPY --from=toolchain --chown=root:root /opt/gcc /opt/gcc
COPY --from=toolchain --chown=root:root /opt/avr-gcc /opt/avr-gcc
COPY --from=build --chown=root:root /repo/apps/compiler_workers/dist/worker.mjs dist/worker.mjs
COPY --from=toolchain --chown=root:root /repo/apps/compiler_workers/resources/calliope resources/calliope
COPY --from=toolchain --chown=root:root /repo/apps/compiler_workers/resources/avr resources/avr
RUN node dist/worker.mjs --unpack && chown -R root:root /app && chmod -R go-w /app /opt/gcc /opt/avr-gcc
EXPOSE 8080
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/worker.mjs"]
