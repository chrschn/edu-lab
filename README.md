# EDU Lab (`edu-lab`)

**EDU Lab** is a browser-based programming environment for educational robots. Students put programs together from blocks, try them out in a 2D simulation, and run them on a real robot. It is an independent TypeScript reimplementation of the [Open Roberta Lab](https://github.com/OpenRoberta/openroberta-lab) and is not affiliated with the Open Roberta project.

## Features

- **Block editor**: [Blockly](https://github.com/raspberrypifoundation/blockly) v11 with a beginner and an expert level, block search, and a toolbox that follows the robot's configuration. Type checks refuse blocks that don't fit. Configuration changes never delete blocks: those that no longer work are marked instead. Programs can be shared as links.
- **31 robot platforms**, each described by a manifest: Calliope mini, micro:bit, Arduino, mBot, LEGO EV3 and SPIKE, Edison, and [more](docs/robot_platforms.md).
- **Code generation** in the browser, from one typed AST: Python, C++, and bytecode for the simulation.
- **2D simulation** for 21 platforms, on a canvas with sensors, obstacles, and sound, plus an interactive view of the robot with its display, LEDs, and buttons.
- **Programs on real robots**, straight from the browser:
  - Calliope mini 1.x and V3, micro:bit, and Joy-Car over WebUSB or WebHID
  - SPIKE Prime with Pybricks firmware over Web Bluetooth, and with LEGO's SPIKE 3 firmware over Web Serial
  - EV3 (ev3dev) and others through the lab server, which the robot's connector program contacts
  - as a file download for robots with none of these connections
- **Self-hosted**: the web app loads nothing from other origins. The interface is available in English and German.

## Status

EDU Lab is an early prototype. Notable gaps:

- The server builds programs for the Calliope mini, micro:bit, Joy-Car, and mBot, and the browser those for Pybricks. The compilers for the other Arduino-based robots, the Festo robots, and the packaging for the TXT 4.0, are still missing.
- Several transports in the manifests, such as the serial bootloaders of the Arduino boards, have no browser driver yet (see the [architecture](docs/architecture.md#direct-browser-hardware-connectivity-packageshardware_web)).
- The API has user accounts, stored programs and configurations, and the import of legacy XML programs, but the web app doesn't use them yet, so a program can only be kept as a share link.
- The MakeCode extensions drawer only loads a built-in sample.

## Architecture

EDU Lab is a pnpm + Turborepo monorepo in TypeScript:

- **Web app** (`apps/web`): React 19, Blockly, Zustand, and Vite.
- **API** (`apps/api`): Fastify 5, Drizzle ORM, and Zod on PostgreSQL, or on embedded PGlite for development and tests without a database server.
- **Compiler** (`apps/compiler_workers`): builds programs in the API's process or, on public servers, in a separate [compiler worker](docs/architecture.md#compiler-worker) container.
- **Shared packages** (`packages/*`): `protocol`, `i18n`, `core_ast`, `platforms`, and `extensions_pxt` run unchanged in the browser, the API, and command-line tools. `simulator` and `hardware_web` serve the web app.

### Workspace Layout

```text
edu-lab/
├── apps/
│   ├── api/                # REST API, database schema & migrations, robot connections, legacy database migration CLI
│   ├── compiler_workers/   # C++ and MicroPython builds, with their libraries and runtimes, & the worker's Dockerfile
│   └── web/                # Web IDE
├── config/
│   └── platforms.json      # Which robot platforms a deployment shows, hides, or disables
├── docs/                   # Architecture, robot platforms, playbooks & conventions
└── packages/
    ├── protocol/           # Zod schemas (manifests, presets, API, shared programs), robot IDs & opcodes
    ├── i18n/               # Translations (English, German) & Blockly message bridge
    ├── core_ast/           # AST, Blockly JSON parser, legacy XML migrator, validator, type checker & code generators
    ├── platforms/          # Robot manifests (one file per family), presets, SVG assets & their ID contracts
    ├── extensions_pxt/     # Client-side MakeCode (pxt) extension loader
    ├── simulator/          # Stack machine VM & 2D simulation engine (scene, drive train, sensors, sound)
    └── hardware_web/       # Browser drivers: DAPLink (WebUSB, WebHID), Pybricks (Web Bluetooth), MicroPython REPL (Web Serial)
```

Directories and source/asset files (`.ts`, `.tsx`, `.css`, `.svg`) are named in snake_case, e.g. `packages/core_ast/src/parser/blockly_json_to_ast.ts`; npm package names stay kebab-case (`@edulab/core-ast`).

### Documentation

- [Architecture](docs/architecture.md): how the parts work, in detail
- [Supported robot platforms](docs/robot_platforms.md): languages, compilers, simulation, and transports of each robot
- [Playbooks](docs/playbooks.md): adding a robot platform, simulation support, a block, or a browser driver
- [Conventions](docs/conventions.md): styling, code style, and third-party assets
- [Accounts, groups and cloud programs](docs/user_accounts.md): logins, teacher groups, templates, autosave and versions, and their deployment settings
- [Security architecture and risk analysis](docs/security_analysis.md): threat model, baseline security controls, and serving-surface risk profile
- [Security guidelines](docs/security_guidelines.md): defensive coding rules for schemas, parsers, codegen, routes, sessions, throttling, and compilers

## Getting Started

### Prerequisites

Building and running a dev instance requires **pnpm 12** and a current release of **Node.js 22, 24, or 26** (at least 22.24.0, 24.24.0, or 26.15.0). Install the system packages for your distribution:

```bash
# Arch Linux / Manjaro / CachyOS
sudo pacman -S --needed nodejs npm pnpm

# Fedora 41+
sudo dnf install nodejs nodejs-npm

# openSUSE Tumbleweed
sudo zypper install nodejs22 npm22

# Debian / Ubuntu (if the nodejs package is older than 22, so take it from NodeSource)
sudo apt install curl ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install nodejs
```

Then provide pnpm, unless your distribution's package already did (pnpm 10 and later switch to the pinned version on their own):

```bash
# Node.js 22 and 24 ship Corepack, which installs the pnpm version pinned in package.json
sudo corepack enable

# Without Corepack (Node.js 26)
sudo npm install -g pnpm@12.21.0
```

Check the versions:

```bash
node --version   # see above
pnpm --version   # 12.21.0
```

### Running in Development Mode

Install the dependencies and start the dev servers:

```bash
pnpm install
pnpm run dev     # Web UI on http://localhost:1999, API on http://localhost:3000
```

The block editor, 2D simulation, and browser-side builds (such as Pybricks) work out of the box without any extra toolchains or a compiler worker.

### Hardware Access and Local Toolchains

To run programs on real robots from the browser, use a Chromium-based browser (Chromium, Google Chrome, Microsoft Edge): Firefox doesn't support WebUSB, WebHID, WebSerial, or WebBluetooth. On Linux, your user also needs access to the USB and serial devices, usually by membership in the `dialout` group (`uucp` on Arch): `sudo usermod -aG dialout $USER`, then log in again. Flashing the Calliope mini 1.x and V3, micro:bit, and Joy-Car over WebUSB and WebHID needs udev rules. For the SPIKE hub with the LEGO firmware, a rule can replace the group membership. Reconnect the device afterwards:

```bash
sudo tee /etc/udev/rules.d/70-edu-lab-daplink.rules <<'EOF'
SUBSYSTEM=="usb", ATTR{idVendor}=="0d28", ATTR{idProduct}=="0204", TAG+="uaccess"
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="0d28", ATTRS{idProduct}=="0204", TAG+="uaccess"
EOF
sudo tee /etc/udev/rules.d/70-edu-lab-lego.rules <<'EOF'
SUBSYSTEM=="tty", ATTRS{idVendor}=="0694", TAG+="uaccess", ENV{ID_MM_DEVICE_IGNORE}="1"
EOF
sudo udevadm control --reload
```

To compile C++ programs locally (or run `test:compiler`) for the Calliope mini 1.x and 2.x, the server needs the Arm GNU Toolchain 9-2019-q4 (x86-64 Linux) and the Calliope library packs. It is the compiler the prebuilt Calliope libraries were built with; newer ones, such as those of most distributions, fail to link them. Unpack the toolchain where the server looks for it (or set `ARM_GCC_BIN_DIR` to its `bin` folder), then fetch and pack the Calliope libraries:

```bash
mkdir -p apps/compiler_workers/.cache/toolchain && cd apps/compiler_workers/.cache/toolchain
curl -fLO https://developer.arm.com/-/media/Files/downloads/gnu-rm/9-2019q4/gcc-arm-none-eabi-9-2019-q4-major-x86_64-linux.tar.bz2
echo "bcd840f839d5bf49279638e9f67890b2ef3a7c9c7a9b25271e83ec4ff41d177a  gcc-arm-none-eabi-9-2019-q4-major-x86_64-linux.tar.bz2" | sha256sum --check
tar xjf gcc-arm-none-eabi-9-2019-q4-major-x86_64-linux.tar.bz2
cd -
./apps/compiler_workers/scripts/pack_calliope_sdk.sh
```

For the AVR boards (mBot, Arduino Uno/Nano, ROB3RTA and BOB3), the server needs the AVR toolchain of the Arduino AVR core, avr-gcc 7.3.0-atmel3.6.1-arduino7, in the same folder or in `AVR_GCC_BIN_DIR`, plus the AVR library packs:

```bash
cd apps/compiler_workers/.cache/toolchain
curl -fLO https://downloads.arduino.cc/tools/avr-gcc-7.3.0-atmel3.6.1-arduino7-x86_64-pc-linux-gnu.tar.bz2
echo "bd8c37f6952a2130ac9ee32c53f6a660feb79bee8353c8e289eb60fdcefed91e  avr-gcc-7.3.0-atmel3.6.1-arduino7-x86_64-pc-linux-gnu.tar.bz2" | sha256sum --check
mkdir avr-gcc && tar xjf avr-gcc-7.3.0-atmel3.6.1-arduino7-x86_64-pc-linux-gnu.tar.bz2 --strip-components=1 -C avr-gcc
cd -
./apps/compiler_workers/scripts/pack_avr_sdk.sh all
```

Without the local toolchains and library packs (or a [compiler worker](#compiler-worker)), C++ programs can't be compiled. `pnpm --filter @edulab/compiler-workers run test:compiler` runs the tests that use the local compilers.

### Compiler Worker

Instead of installing the C++ toolchains locally—and always on public servers—you can run them in the isolated [compiler worker](docs/architecture.md#compiler-worker) container defined in `apps/compiler_workers/docker/Dockerfile`. The commands below use `podman`; `docker` takes the same options.

Build the image from the repository root (this installs both the Arm and AVR toolchains and library packs):

```bash
podman build -f apps/compiler_workers/docker/Dockerfile -t edu-lab-compiler .
```

Generate a shared secret of at least 32 characters (without `--dev`, the worker refuses to start with a shorter secret or as root) and start the container bound to loopback for a host-run dev API:

```bash
SECRET=$(openssl rand -hex 24)
podman run -d --name edu-lab-compiler --read-only \
  -p 127.0.0.1:8080:8080 \
  --user 1000:1000 -e COMPILER_WORKER_SECRET="$SECRET" \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m --cpus 2 --cap-drop ALL \
  --security-opt no-new-privileges --memory 1g --pids-limit 128 edu-lab-compiler
```

For production or containerized API setups, omit `-p`, attach both containers to `podman network create --internal edu-lab-compiler`, and set `COMPILER_WORKER_URL=http://edu-lab-compiler:8080` on the API container.

Verify the worker is up, then start the dev servers pointing at it:

```bash
curl http://127.0.0.1:8080/health
COMPILER_WORKER_URL=http://127.0.0.1:8080 COMPILER_WORKER_SECRET="$SECRET" pnpm run dev
```

You can also test C++ compilation directly against the worker:

```bash
curl -X POST http://127.0.0.1:8080/compile \
  -H "Authorization: Bearer $SECRET" \
  -H "Content-Type: application/json" \
  -d '{"robot":"uno","programName":"test","sourceCode":"#include <Arduino.h>\nvoid setup() {}\nvoid loop() {}\n"}'
```

To stop and remove the container when you are done:

```bash
podman rm -f edu-lab-compiler
```

## Quick Start Commands

```bash
# Install dependencies
pnpm install

# Validate the SVG element IDs of all robot chassis, presets & robot views
pnpm run validate:svg

# Regenerate the chassis geometry after editing a chassis SVG or adding one to a manifest
pnpm run generate:svg

# Regenerate Drizzle SQL migrations after editing apps/api/src/db/schema.ts
pnpm run db:generate

# Run typecheck and unit/integration test suites across all packages & apps
pnpm run typecheck
pnpm run test

# Format all files with Prettier, or only check the formatting
pnpm run format
pnpm run format:check

# Lint all packages against the code style, or apply the automatic fixes
pnpm run lint
pnpm run lint:fix

# Build production bundles
pnpm run build

# Start Web UI (http://localhost:1999) & API server (http://localhost:3000)
pnpm run dev

# Start Web UI & API server with HTTP request logging enabled
DEBUG=1 pnpm run dev

# Migrate a legacy HSQLDB openroberta-db.script dump into PostgreSQL / PGlite
pnpm run migrate:legacy /path/to/openroberta-db.script
```

## Deployment Configuration

`config/platforms.json` sets each robot platform to `visible` (shown in the robot selector), `hidden` (loadable only with `?loadSystem=<robotId>`), or `disabled` (neither shown nor loadable). The file in this repository shows only some of the platforms. The API reads it at startup. The web build copies it to `dist/platforms.json`, which the app fetches on every load, so a deployment can replace that file without rebuilding. Set `EDU_LAB_PLATFORMS_CONFIG` to use a different file for both the API and the web build or dev server. See the [architecture](docs/architecture.md#per-deployment-platform-availability) for details.

`config/chat.json` configures the AI chat buddy: whether it is on, the OpenAI-compatible providers to choose from (endpoint, model and the environment variable that holds each API key) and the one in use, rate limits and token budgets. It is off in this repository; set `"enabled": true`, pick a provider and set its key's variable to turn it on. See the [architecture](docs/architecture.md#ai-chat-buddy-eddi-appsapisrcchat-appswebsrcchat) for details.

## Code Style

All TypeScript follows the [Google TypeScript Style Guide](https://google.github.io/styleguide/tsguide.html). ESLint (`eslint.config.mjs`) enforces its rules, and Prettier (`.prettierrc.json`: single quotes, trailing commas, 100 columns) owns the layout. The project's exceptions to the guide, such as default exports in `*.config.ts` files and Blockly callbacks that receive the block as `this`, are documented in [`docs/conventions.md`](docs/conventions.md#code-style-google-typescript-style-guide).

There are no git hooks, so format and lint before committing:

```bash
pnpm run format   # rewrite all files in the Prettier layout
pnpm run lint     # report style-guide violations (pnpm run lint:fix applies the automatic fixes)
```

To format a single file, run `pnpm exec prettier --write path/to/file.ts`. Editors with the Prettier and ESLint extensions pick up the same configuration, so format-on-save produces the same result as `pnpm run format`.

## License

EDU Lab is licensed under the [Apache License 2.0](LICENSE). [NOTICE](NOTICE) has the copyright notices, and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists the origin and licenses of material from the Open Roberta Lab and other sources.

EDU Lab is not affiliated with, endorsed or sponsored by the makers of the robots and software it supports. LEGO, MINDSTORMS, SPIKE and BOOST are trademarks of the LEGO Group. Calliope mini, micro:bit, Arduino, mBot, Makeblock, Edison, ROB3RTA, BOB3, Pybricks, Open Roberta and all other product names are trademarks of their respective owners; EDU Lab uses them only to name the hardware and software that it works with.
