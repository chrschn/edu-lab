# EDU Lab (`edu-lab`)

**EDU Lab** is a cloud-native, isomorphic TypeScript reimplementation of the [Open Roberta Lab](https://github.com/OpenRoberta/openroberta-lab), built with:

- **Frontend (`apps/web`)**: React 19, TypeScript, Official Blockly v11+ (`https://github.com/raspberrypifoundation/blockly`), Zustand, and its own visual design, structured into modular feature directories (`blockly/`, `configuration/`, `simulation/`, `hardware/`, `extensions/`, `code/`, `components/`, `store/`).
- **Backend (`apps/api`)**: Fastify, Drizzle ORM, Zod, PostgreSQL 16 (production: AWS RDS / GCP Cloud SQL) & embedded PGlite (`@electric-sql/pglite` for zero-Docker local development and testing).
- **Isomorphic Core (`packages/core_ast`, `packages/protocol`, `packages/i18n`, `packages/platforms`, `packages/extensions_pxt`, `packages/simulator`, `packages/hardware_web`)**: Shared AST, non-destructive configuration validator, code generators (`Python`, `C++`, `Java`, `Aseba`, `StackMachine`), legacy `<export>` / `<block_set>` XML migrator, 31 robot platform manifests (including **Festo Bionics Kit V2** `festobionicv2`), 100% client-side MakeCode (`pxt`) extension loader, SVG-driven 2D `<canvas>` simulator, and direct browser `WebUSB` / `WebHID` / `WebSerial` / `WebBluetooth` / `WebAudio` hardware drivers.

## Workspace Layout

```text
edu-lab/
├── config/
│   └── platforms.json      # Which robot platforms a deployment shows, hides, or disables
├── apps/
│   ├── api/                # Fastify REST API, Drizzle ORM (PostgreSQL / PGlite), RobotCommunicator, & Legacy HSQLDB Migration CLI
│   ├── compiler_workers/   # Stateless CompilerSandboxRunner (local + compiler worker) & the worker's Dockerfile
│   └── web/                # React 19 + Official Blockly v11+ Web IDE
└── packages/
    ├── protocol/           # Shared Zod schemas, opcodes (C.ts), & manifest contracts
    ├── i18n/               # Unified JSON translation tables & Blockly.Msg bridge
    ├── core_ast/           # Discriminated-union AST, non-destructive validator, codegens, & legacy XML migrator
    ├── platforms/          # All 31 active robot plugins (one manifest file per robot family), preset configurations, SVG assets, & validate:svg
    ├── extensions_pxt/     # 100% client-side MakeCode (pxt.json + edulab.json + //% TS) loader
    ├── simulator/          # Stack-Machine VM & SVG-driven 2D <canvas> physics/sensor engine
    └── hardware_web/       # Browser drivers: Pybricks over Web Bluetooth, MicroPython raw REPL over Web Serial, DAPLink over WebHID and WebUSB
```

Directories and source/asset files (`.ts`, `.tsx`, `.css`, `.svg`) are named in snake_case, e.g. `packages/core_ast/src/parser/blockly_json_to_ast.ts`; npm package names stay kebab-case (`@edulab/core-ast`).

More documentation is in [`docs/`](docs/): the [architecture](docs/architecture.md), the [supported robot platforms](docs/robot_platforms.md), [playbooks](docs/playbooks.md) for common tasks, and the [conventions](docs/conventions.md) for styling, code style, and third-party assets.

## Getting Started

Building and running a dev instance requires **Node.js ≥ 22** and **pnpm 9**. Install the system packages for your distribution:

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

Then provide pnpm, unless your distribution's package already did (a newer pnpm switches to the pinned version on its own):

```bash
# Node.js 22 and 24 ship Corepack, which installs the pnpm version pinned in package.json
sudo corepack enable

# Without Corepack (Node.js 25+)
sudo npm install -g pnpm@9.15.4
```

Check the versions, then install the dependencies and start the dev servers:

```bash
node --version   # v22 or newer
pnpm --version   # 9.15.4
pnpm install
pnpm run dev     # Web UI on http://localhost:1999, API on http://localhost:3000
```

To run programs on real robots from the browser, use a Chromium-based browser (Chromium, Google Chrome, Microsoft Edge): Firefox doesn't support WebUSB, WebHID, WebSerial, or WebBluetooth. On Linux, your user also needs access to the USB and serial devices, usually by membership in the `dialout` group (`uucp` on Arch): `sudo usermod -aG dialout $USER`, then log in again. Flashing the Calliope mini, micro:bit, and Joy-Car over WebUSB and WebHID needs udev rules; reconnect the board afterwards:

```bash
sudo tee /etc/udev/rules.d/70-edu-lab-daplink.rules <<'EOF'
SUBSYSTEM=="usb", ATTR{idVendor}=="0d28", ATTR{idProduct}=="0204", TAG+="uaccess"
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="0d28", ATTRS{idProduct}=="0204", TAG+="uaccess"
EOF
sudo udevadm control --reload
```

To compile C++ programs for the Calliope mini 1.x and 2.x, the server needs the Arm GNU Toolchain 9-2019-q4 (x86-64 Linux). Newer versions, such as those of most distributions, may produce programs that need too much of the board's small RAM. Unpack it where the server looks for it, or set `ARM_GCC_BIN_DIR` to its `bin` folder:

```bash
mkdir -p apps/compiler_workers/.cache/toolchain && cd apps/compiler_workers/.cache/toolchain
curl -fLO https://developer.arm.com/-/media/Files/downloads/gnu-rm/9-2019q4/gcc-arm-none-eabi-9-2019-q4-major-x86_64-linux.tar.bz2
echo "bcd840f839d5bf49279638e9f67890b2ef3a7c9c7a9b25271e83ec4ff41d177a  gcc-arm-none-eabi-9-2019-q4-major-x86_64-linux.tar.bz2" | sha256sum --check
tar xjf gcc-arm-none-eabi-9-2019-q4-major-x86_64-linux.tar.bz2
```

Without it, these programs can't be compiled. `pnpm --filter @edulab/compiler-workers run test:compiler` runs the tests that use the compiler. Public servers compile C++ in a [compiler worker](docs/architecture.md#compiler-worker).

## Quick Start Commands

```bash
# Install dependencies
pnpm install

# Validate SVG anchor IDs across all robot chassis & preset SVG assets
pnpm run validate:svg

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

`config/platforms.json` sets each robot platform to `visible` (shown in the robot selector), `hidden` (loadable only with `?loadSystem=<robotId>`), or `disabled` (neither shown nor loadable). The API reads it at startup. The web build copies it to `dist/platforms.json`, which the app fetches on every load, so a deployment can replace that file without rebuilding. Set `EDU_LAB_PLATFORMS_CONFIG` to use a different file for both the API and the web build or dev server. See the [architecture](docs/architecture.md#per-deployment-platform-availability) for details.

## Code Style

All TypeScript follows the [Google TypeScript Style Guide](https://google.github.io/styleguide/tsguide.html). ESLint (`eslint.config.mjs`) enforces its rules, and Prettier (`.prettierrc.json`: single quotes, trailing commas, 100 columns) owns the layout. The project's exceptions to the guide, such as default exports in `*.config.ts` files and Blockly callbacks that receive the block as `this`, are documented in [`docs/conventions.md`](docs/conventions.md#code-style-google-typescript-style-guide).

There are no git hooks, so format and lint before committing:

```bash
pnpm run format   # rewrite all files in the Prettier layout
pnpm run lint     # report style-guide violations (pnpm run lint:fix applies the automatic fixes)
```

To format a single file, run `pnpm exec prettier --write path/to/file.ts`. Editors with the Prettier and ESLint extensions pick up the same configuration, so format-on-save produces the same result as `pnpm run format`.
