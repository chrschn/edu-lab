# EDU Lab (`edu-lab`)

**EDU Lab** is a browser-based programming environment for educational robots. Students put programs together from blocks, try them out in a 2D simulation, and run them on a real robot. It is an independent TypeScript reimplementation of the [Open Roberta Lab](https://github.com/OpenRoberta/openroberta-lab) and is not affiliated with the Open Roberta project.

## Features

- **Block editor**: [Blockly](https://github.com/raspberrypifoundation/blockly) v11 with beginner and expert levels, block search, and a toolbox that follows the robot's configuration. Type checks refuse blocks that don't fit. Configuration changes never delete blocks: those that no longer work are marked with warnings instead. Legacy Open Roberta XML programs can be imported, and programs can be shared as `#share=` links without an account.
- **Declarative robot platforms**: [11 supported platforms](#supported-robot-platforms) enabled by default (out of [31 platform manifests](docs/robot_platforms.md)), covering Calliope mini, LEGO EV3, SPIKE Prime, BOOST Move hub, Arduino Uno & Nano, mBot, ROB3RTA, and BOB3.
- **Code generation** in the browser, from one typed AST: Python, C++, and bytecode for the simulation.
- **2D simulation** on a canvas with measured chassis geometry, sensors, obstacles, Web Audio sound, and local Web Speech, plus an interactive view of the robot with its LED matrix or display, LEDs, buttons, and touch pads.
- **Programs on real robots**, straight from the browser via WebHID, WebUSB, WebSerial, and WebBluetooth (plus the server's token daemon for `ev3dev` and file downloads where direct flashing isn't available).
- **Serial monitor**: live drawer showing print output and runtime errors from both the 2D simulation and connected robots (Pybricks, MicroPython REPL, USB serial after STK500 flashing, and DAPLink UART).
- **Neural networks (xNN)**: interactive feed-forward neural network editor and blocks across supported platforms, running in the simulation and in generated Python and C++ ([details](docs/neural_networks.md)).
- **AI chat buddy ("Eddi")**: optional context-aware assistant that sees the active robot, hardware configuration, neural network, and program blocks, explains concepts, points to UI elements, and offers draggable Blockly snippets without modifying the user's program directly.
- **Accounts, classroom groups, and cloud programs**: optional accounts (with parental email consent for users under 16), teacher groups with class codes, printable login cards with picture passwords, and group templates, plus cloud program autosave and per-run version history ([details](docs/user_accounts.md)).
- **Self-hosted and privacy-friendly**: the web app loads nothing from external origins and sets no cookies for anonymous visitors. The interface is available in English and German.

## Supported Robot Platforms

The following platforms are enabled (`visible`) by default in [`config/platforms.json`](config/platforms.json), listed in the order of the robot selector (all 11 also support **xNN** neural networks; see [`docs/robot_platforms.md`](docs/robot_platforms.md) for all 31 manifests):

| Platform                      | ID                   | Language        | 2D Simulation       | Robot Connection                               | Serial Monitor     |
| :---------------------------- | :------------------- | :-------------- | :------------------ | :--------------------------------------------- | :----------------- |
| **Calliope mini 1.3 / 2.0**   | `calliope2017NoBlue` | C++ (`.hex`)    | Yes (+ Calli:bot 2) | WebHID / WebUSB (DAPLink, SWD), file download¹ | Sim + USB UART¹    |
| **BOOST Move Hub (Pybricks)** | `movePybricks`       | Python (`.mpy`) | Yes                 | Web Bluetooth (Pybricks)                       | Sim + Robot        |
| **EV3 (ev3dev)**              | `ev3dev`             | Python (`.py`)  | Yes                 | Lab server (`token-daemon`)                    | Sim only           |
| **EV3 (Pybricks)**            | `ev3pybricks`        | Python (`.mpy`) | Yes                 | Web Serial (USB or Bluetooth RFCOMM)           | Sim + Robot        |
| **Spike Prime (Pybricks)**    | `spikePybricks`      | Python (`.mpy`) | Yes                 | Web Bluetooth (Pybricks)                       | Sim + Robot        |
| **Spike Prime (LEGO)**        | `spike`              | Python (`.py`)  | Yes                 | Web Serial (MicroPython raw REPL)              | Sim + Robot        |
| **Arduino Uno**               | `uno`                | C++ (`.hex`)    | No                  | Web Serial (STK500v1)                          | Robot (USB serial) |
| **Arduino Nano**              | `nano`               | C++ (`.hex`)    | No                  | Web Serial (STK500v1)                          | Robot (USB serial) |
| **mBot**                      | `mbot`               | C++ (`.hex`)    | Yes                 | Web Serial (STK500v1)                          | Sim + Robot        |
| **BOB3** _(beta)_             | `bob3`               | C++ (`.hex`)    | No                  | Web Serial via ProgBob (STK500v2)              | No                 |
| **ROB3RTA**                   | `rob3rta`            | C++ (`.hex`)    | Yes (board view)    | Web Serial via ProgBob (STK500v2)              | No                 |

¹ _Calliope mini 1.x flashes directly over WebHID/WebUSB (and streams serial output on DAPLink firmware with the UART bridge); Calliope mini 2.0 (J-Link) uses file download._

## Current Limitations

Beyond the 11 supported platforms above, `packages/platforms` defines 20 additional manifests (including Calliope mini V3, micro:bit V1/V2, Joy-Car, Edison V2/V3, mBot 2, Arduino Mega & Nano 33 BLE, Bot'n Roll, Festo Bionic, TXT 4.0, Robotino, and WeDo 2.0) that remain `hidden` by default in [`config/platforms.json`](config/platforms.json) while their toolchains, browser drivers, or hardware checks are still in progress:

- Server-side builds currently cover Calliope mini (1.x/2.x C++ and V3 MicroPython), micro:bit (V1/V2), Joy-Car, mBot, Arduino Uno and Nano, ROB3RTA, and BOB3, while Pybricks `.mpy` bytecode compiles in the browser via WebAssembly. Compilers and packagers for Arduino Mega, Nano 33 BLE, Bot'n Roll, the Festo robots (`arm-esp32`), and TXT 4.0 (`python-zip`) are not implemented yet.
- Browser drivers are not yet implemented for `webserial-bossa` (Nano 33 BLE), `webserial-esptool` (Festo), `webble-wedo` (WeDo 2.0), `webaudio-edison` (Edison), STK500v2 on Arduino Mega, or the mBot 2 serial protocol (see the [architecture](docs/architecture.md#direct-browser-hardware-connectivity-packageshardware_web)).
- The MakeCode (`pxt`) extensions drawer currently loads a built-in sample extension and can be hidden per deployment via [`config/features.json`](config/features.json).

## Architecture

EDU Lab is a pnpm + Turborepo monorepo in TypeScript:

- **Web app** (`apps/web`): React 19, Blockly, Zustand, and Vite (with an unprivileged Nginx container image for production).
- **API** (`apps/api`): Fastify 5, Drizzle ORM, and Zod on PostgreSQL, or on embedded PGlite for development and tests without a database server.
- **Compiler** (`apps/compiler_workers`): builds programs in the API's process during local `--dev` runs or, on public servers, in an isolated rootless [compiler worker](docs/architecture.md#compiler-worker) container.
- **Shared packages** (`packages/*`): `protocol`, `i18n`, `blocks`, `core_ast`, `platforms`, and `extensions_pxt` run unchanged in the browser, the API, and command-line tools. `simulator` and `hardware_web` serve the web app.

### Workspace Layout

```text
edu-lab/
├── apps/
│   ├── api/                # REST API, auth/groups/cloud storage, chat, DB migrations, legacy DB migrator & Dockerfile
│   ├── compiler_workers/   # C++ and MicroPython builds, SDK packaging scripts, & rootless worker Dockerfile
│   └── web/                # Web IDE & Nginx production Dockerfile
├── compose.yaml            # Four-container production stack (web, api, db, compiler) for Podman or Docker Compose
├── config/
│   ├── chat.json           # AI chat buddy providers, model configs, rate limits & token budgets
│   ├── features.json       # Per-deployment UI feature flags (e.g. Extensions drawer visibility)
│   ├── mail.example.json   # SMTP configuration template for account verification & password resets
│   └── platforms.json      # Which robot platforms a deployment shows, hides, or disables
├── deploy/                 # Forced-command SSH deployment helper for CI/CD
├── docs/                   # Architecture, deployment, platforms, accounts, xNN, security & playbooks
└── packages/
    ├── blocks/             # Blockly-free block definitions (JSON), shared by the web app and the API
    ├── core_ast/           # AST, Blockly JSON parser, legacy XML migrator, DSL, validator, type checker & codegens
    ├── extensions_pxt/     # Client-side MakeCode (pxt) extension loader
    ├── hardware_web/       # Browser drivers: DAPLink (WebHID/WebUSB), Pybricks (BLE/Serial), REPL, STK500 & ProgBob
    ├── i18n/               # Translations (English, German) & Blockly message bridge
    ├── platforms/          # Robot manifests (one file per family), presets, SVG assets & their ID contracts
    ├── protocol/           # Zod schemas (manifests, presets, accounts, chat, API, shared programs) & opcodes
    └── simulator/          # Stack machine VM & 2D simulation engine (scene, drive train, sensors, sound)
```

Directories and source/asset files (`.ts`, `.tsx`, `.css`, `.svg`) are named in snake_case, e.g. `packages/core_ast/src/parser/blockly_json_to_ast.ts`; npm package names stay kebab-case (`@edulab/core-ast`).

### Documentation

- [Architecture](docs/architecture.md): how the parts work, in detail
- [Production deployment](docs/deployment.md): running the containerized stack with Podman or Docker Compose, TLS proxy setup, and backups
- [Supported robot platforms](docs/robot_platforms.md): languages, compilers, simulation, and transports of each robot
- [Accounts, groups and cloud programs](docs/user_accounts.md): logins, teacher groups, templates, autosave and versions, and their deployment settings
- [Neural networks (xNN)](docs/neural_networks.md): network model, legacy import, blocks, simulation, and code generation
- [Playbooks](docs/playbooks.md): adding a robot platform, simulation support, a block, or a browser driver
- [Conventions](docs/conventions.md): styling, code style, and third-party assets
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

To run programs on real robots from the browser, use a Chromium-based browser (Chromium, Google Chrome, Microsoft Edge): Firefox doesn't support WebUSB, WebHID, WebSerial, or WebBluetooth. On Linux, your user also needs access to USB and serial devices, usually by membership in the `dialout` group (`uucp` on Arch): `sudo usermod -aG dialout $USER`, then log in again (covers Arduino, mBot, ProgBob, and USB/Bluetooth serial hubs). Flashing the Calliope mini 1.x and V3, micro:bit, and Joy-Car over WebUSB and WebHID needs udev rules. For LEGO hubs over USB serial, a rule can replace the group membership. Reconnect the device afterwards:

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

### Production Stack (Podman / Docker Compose)

For a full deployment, [`compose.yaml`](compose.yaml) runs the static Nginx frontend (`web`), Fastify server (`api`), PostgreSQL 17 (`db`), and isolated rootless C++ worker (`compiler`) in separate containers. Copy [`.env.example`](.env.example) to `.env`, generate the required secrets, and start the stack:

```bash
podman compose up -d --build   # or: docker compose up -d --build
```

See [`docs/deployment.md`](docs/deployment.md) for reverse-proxy TLS setup, configuration volume mounts, scaling, and automated backups.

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

- `config/platforms.json` sets each robot platform to `visible` (shown in the robot selector), `hidden` (loadable only with `?loadSystem=<robotId>`), or `disabled` (neither shown nor loadable). The file in this repository shows the supported launch platforms by default. The API reads it at startup; the web build copies it to `dist/platforms.json` and fetches it on load, so a deployment can replace it without rebuilding. Set `EDU_LAB_PLATFORMS_CONFIG` to point to another file. See the [architecture](docs/architecture.md#per-deployment-platform-availability) for details.
- `config/features.json` toggles optional UI surfaces per deployment (currently `extensionsDrawer`), fetched at `/features.json` like `platforms.json` and overridable at build/dev time with `EDU_LAB_FEATURES_CONFIG`.
- `config/chat.json` (override with `EDU_LAB_CHAT_CONFIG`) configures the AI chat buddy: whether it is enabled, access mode (`anonymous` or `login`), named OpenAI-compatible providers (endpoint, model configurations, pricing, and the environment variable holding each API key), rate limits, and daily/monthly token budgets. Even with `"enabled": true`, the chat stays off until the active provider's API key variable (e.g. `EDU_LAB_MELIOUS_API_KEY`) is set. See the [architecture](docs/architecture.md#ai-chat-buddy-eddi-appsapisrcchat-appswebsrcchat) and [chat debug tools](docs/chat_debug.md) for details.
- `config/mail.json` (copy from [`config/mail.example.json`](config/mail.example.json)) configures outbound SMTP for email verification, parental consent, password resets, and inactivity reminders. See [`docs/user_accounts.md`](docs/user_accounts.md) and [`docs/deployment.md`](docs/deployment.md).
- `config/privacy.md` and `config/imprint.md` (gitignored; adapt from [`docs/legal/privacy.example.md`](docs/legal/privacy.example.md) and [`docs/legal/imprint.example.md`](docs/legal/imprint.example.md)) provide the operator's `/privacy` and `/imprint` pages—served automatically in `pnpm run dev` and mounted into `/usr/share/nginx/html/` in production (see [`docs/deployment.md`](docs/deployment.md)).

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
