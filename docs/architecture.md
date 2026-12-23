# Architecture

How EDU Lab is built, from the repository layout to the database. The rules for everyday work are in [AGENTS.md](../AGENTS.md).

## Repository & Monorepo Structure

Multi-package **pnpm Workspaces + Turborepo + TypeScript (Node 22 LTS)** monorepo:

```text
edu-lab/
├── package.json                  # Root scripts (build, dev, test, typecheck, validate:svg, generate:svg, db:generate, migrate:legacy)
├── pnpm-workspace.yaml           # Workspace globs (apps/*, packages/*)
├── config/platforms.json         # Default per-deployment platform availability (visible / hidden / disabled)
├── config/features.json          # Per-deployment feature flags (e.g. Extensions drawer visibility)
├── config/chat.json              # AI chat buddy: on/off, model endpoint, rate limits, token budgets
├── turbo.json                    # Turborepo task pipeline
├── tsconfig.base.json            # Strict TypeScript config (ES2022, Bundler, noImplicitOverride: true)
├── LICENSE                       # Apache License 2.0 (the lab's license)
├── NOTICE                        # Copyright, reimplementation note & the legacy Open Roberta Lab's NOTICE
├── THIRD_PARTY_NOTICES.md        # Origin & license of every third-party asset copied into the repo ([conventions](conventions.md#third-party-assets-self-hosted-with-origin-and-license))
├── apps/
│   ├── api/                      # Fastify 5 REST server, Drizzle ORM (PostgreSQL + PGlite), RobotCommunicator
│   │   ├── drizzle/              # Committed Drizzle Kit SQL migrations & schema snapshots
│   │   ├── drizzle.config.ts     # Drizzle Kit configuration pointing at src/db/schema.ts
│   │   └── src/
│   │       ├── app.ts            # Fastify app: sessions, then the routes/ (account, group, program, configuration, workflow, robot, chat)
│   │       ├── auth/             # password.ts (scrypt + legacy upgrade), session.ts (cookie, CSRF check, guards), throttle.ts, class_code.ts, picture_password.ts
│   │       ├── mail/mailer.ts    # Account mails: SMTP from config/mail.json, or the log (and .local-data/dev_mail.log in dev)
│   │       ├── storage/          # content_store.ts (deduplicated, gzipped program and configuration contents) & content_sweep.ts
│   │       ├── daily_sweep.ts    # Daily job: unreferenced contents, expired sessions and account tokens
│   │       ├── db/               # schema.ts (Drizzle tables) & client.ts (pg Pool vs embedded PGlite + auto-migrator)
│   │       └── cli/migrate_legacy_db.ts # Streaming HSQLDB .script -> PostgreSQL/PGlite migrator
│   ├── compiler_workers/         # Stateless cross-compiler orchestrator (LocalProcess & CloudHttp runners)
│   │   ├── src/index.ts          # CompilerSandboxRunner (avr, arm-esp32, mbed-calliope, mbed-hex-merge, python-mpy)
│   │   ├── src/micropython_hex.ts # mbed-hex-merge: main.py into the MicroPython runtime HEX (V3 inlines libraries)
│   │   ├── src/calliope_cpp.ts   # mbed-calliope: C++ → HEX with arm-none-eabi-g++ (libraries: calliope_sdk.ts)
│   │   ├── src/avr_cpp.ts        # avr: C++ → HEX with avr-g++ for robots with an AVR target (mBot)
│   │   ├── src/cpp_build.ts      # What both C++ builds share: queue, build folder, tool runs (toolchain.ts)
│   │   ├── src/worker_server.ts  # The compiler worker's HTTP server (entry point: worker.ts)
│   │   ├── resources/micropython/ # Runtime images (micro:bit V1/V2, Calliope V3) and the V3 Python libraries
│   │   ├── resources/calliope/   # Built on demand (gitignored) by scripts/pack_calliope_sdk.sh
│   │   ├── resources/avr/        # Built on demand (gitignored) by scripts/pack_avr_sdk.sh
│   │   ├── libraries/            # EDU Lab's own Arduino libraries, packed with the others (lcd_i2c)
│   │   └── docker/Dockerfile     # The compiler worker's image
│   └── web/                      # React 19 + Official Blockly v11+ + Zustand frontend (Vite)
│       └── src/
│           ├── app.tsx           # Top-level IDE layout shell composing workspace tabs, drawers & modals
│           ├── account/          # Login dialog, account menu & view, groups & login cards, program dialogs, standalone pages (/privacy, /verify, /reset)
│           ├── api/              # api_client.ts, cloud_programs.ts (open, autosave, versions), save_queue.ts (backoff), cloud_configurations.ts
│           ├── assets/           # Bundled static assets: edu_lab_logo.svg, edu_wordmark.svg, fonts/ (self-hosted Roboto + OFL texts)
│           ├── blockly/          # nepo_blocks.ts (registration of the shared block defs), field and mutator code, toolbox_builder.ts, blockly_workspace_pane.tsx
│           ├── code/             # source_code_drawer.tsx (target code viewer & nativeCodeOverride editor)
│           ├── components/       # TopNavbar, SubheaderTabBar, ToastRegion, RightDrawerShell, RobotSelectorModal
│           ├── configuration/    # configuration_tab.tsx (presets, cloud configs, kinematics), component_editor.tsx (components & connections)
│           ├── extensions/       # pxt_extension_drawer.tsx (MakeCode loader UI) & neural_network/ (xNN tab)
│           ├── hardware/         # hardware_runner.ts (WebHardwareConnectionManager & Run on Robot action)
│           ├── icons/            # icons.ts (inlined SVG paths: Material Symbols + own icons) & icon.tsx (<Icon>)
│           ├── serial/           # serial_monitor_drawer.tsx (what programs print, from the simulation and the robot), serial_sources.ts
│           ├── simulation/       # simulation_engine.ts (scene + stepping, mounted in App), simulation_drawer.tsx, canvas_renderer.ts, sound_player.ts (Web Audio) & speech_player.ts (Web Speech API)
│           ├── store/use_lab_store.ts  # Zustand store (workspace, config, presets, URL params, diagnostics, UI state)
│           └── styles/           # Global theme: tokens.css (palette), base.css (reset), primitives.css (shared .edu-* UI)
│                                 # (component-specific rules live in a co-located <component>.css next to each .tsx)
└── packages/
    ├── protocol/                 # Zero-dep Zod schemas: RobotPluginManifest, BlockPlacement, PresetConfiguration, C opcodes; connections.ts (hardware catalogue helpers)
    ├── blocks/                   # Blockly-free block definitions per category (Blockly JSON), shared by web and API
    ├── i18n/                     # Flat TypeScript translation dictionaries (en, de), t(), applyToBlocklyMsg()
    ├── core_ast/                 # Isomorphic compiler core:
    │   └── src/
    │       ├── ast/nodes.ts      # Discriminated-union AST (NepoProgram, NepoStmt, NepoExpr, NepoSourceMeta)
    │       ├── parser/           # blockly_json_to_ast.ts (Blockly JSON -> NepoProgram AST) with a parser registry; blocks/ holds the parsers per category
    │       ├── migrator/legacy_xml_migrator.ts # Legacy <export>/<block_set> XML -> Blockly v11+ JSON + ConfigurationModel
    │       └── visitors/         # validator_visitor.ts, type_checker.ts, configuration_validator.ts, stack_machine_visitor.ts, codegens/{python,cpp}_visitor.ts
    ├── platforms/                # All 31 robot manifests, preset configs, SVG anchor contracts, & validate:svg
    │   ├── assets/               # robot_chassis/ (top views), robot_views/ (front views), backgrounds/
    │   ├── scripts/validate_svg.ts # Build-time verifier matching svg_ids.ts against SVG files
    │   └── src/manifests/        # One file per robot family (calliope.ts, ev3.ts, …); index.ts orders ALL_ROBOT_PLATFORMS
    ├── extensions_pxt/           # 100% client-side MakeCode loader (pxt.json + edulab.json + //% TS parser)
    ├── simulator/                # StackMachineInterpreter VM & SVG-driven 2D <canvas> SimulationScene
    └── hardware_web/             # Browser drivers (Pybricks over Web Bluetooth, MicroPython raw REPL over Web Serial, DAPLink over WebHID and WebUSB) and transport helpers
```

- **Dependency Graph**: `@edulab/protocol` has no internal dependencies. `@edulab/i18n`, `@edulab/blocks`, `@edulab/core-ast`, `@edulab/platforms`, and `@edulab/extensions-pxt` are 100% isomorphic (run identically in browser, Fastify API, and CLI).

## Declarative Platform Manifests & Dynamic Toolbox Filtering

1. Every robot platform is defined declaratively in `packages/platforms/src/manifests/<family>.ts` (one file per robot family, e.g. `calliope.ts`, `ev3.ts`, `edison.ts`) conforming to `RobotPluginManifestSchema` (`packages/protocol/src/manifest.ts`). Family-specific builders and default components stay private to their file; helpers shared across families belong in `common_blocks.ts` / `svg_ids.ts`. `manifests/index.ts` assembles `ALL_ROBOT_PLATFORMS`, whose order is the robot selector's display order.
2. **Toolbox Tiers & Single-Level Subcategories**:
   - Each block placement (`BlockPlacementSchema`) specifies `tier: 'beginner' | 'expert'`, `category: CategoryId` (standard `ACTION`, `SENSORS`, `CONTROL`, etc., or custom extension categories like `'CALLIBOT2'`), and an optional single-level `subcategory?: string` (`'DRIVE'`, `'MOVE'`, `'DISPLAY'`, `'LIGHTS'`, `'SOUND'`, `'PIN'`).
   - In `1 (Beginner)` mode, only `beginner` blocks are shown flat inside their category. In `2 (Advanced)` mode, both `beginner` and `expert` blocks are shown, grouped into single-level subcategory flyouts where `subcategory` is defined.
3. **Configuration-Driven Toolbox Filtering**:
   - `filterToolboxPlacements(manifest, config, tier, activeExtensions)` (`packages/core_ast/src/visitors/validator_visitor.ts`) dynamically hides blocks whose `availabilityRule` (`requiresComponent` or `requiresDifferentialDrive`) is not satisfied by `config.components`, or (`requiresLedMatrix`, e.g. the image category) whose robot view has no LED `matrix`, or whose matrix is a module (a non-built-in `LEDMATRIX` type in the catalogue, as on the mBot) that the configuration leaves out, in which case the validator also reports the display blocks as missing a component; `unlessLedMatrix` hides a block on robots that have one (e.g. the plain "show image" block, which LED matrices replace with one holding a matrix image and one holding a predefined image). Built-in board components (`isBuiltin: true` or `availabilityRule: { kind: 'always' }`) always remain visible.
4. **Hardware Catalogues & Connections**:
   - A manifest's `hardware` lists the robot's `connectors` (ports, pins, and onboard elements such as buttons, each with the capabilities it `provides`) and the `componentTypes` that can be configured. Each component type has connection `slots` that require capabilities, so the catalogue alone decides where a component fits: EV3 sensor ports provide `sensor` and motor ports `motor`, while every SPIKE port provides `lpf2`, which all its component types require. Robots with `configurationStyle: 'fixed'` have no catalogue. Builders shared across families are in `packages/platforms/src/hardware.ts`.
   - A component stores one connector ID per slot in `connections`; a single connection is always `PORT`, whether the robot calls it a pin or a port. A slot with `references` takes no connector but names the connector of a configured component, e.g. a drive's `MOTOR_L` names a motor's port. Connectors with different capabilities may share an ID (Calliope button A and motor port A); `resolveConnector` picks the one that fits the slot. An `optional` slot may stay unconnected, e.g. the RGBLED slot, which the Calliope's own LED leaves empty and the Calli:bot's four LEDs fill.
   - `packages/protocol/src/connections.ts` resolves connectors, lists the free ones that fit a slot (`connectorOptions`), and suggests new components; the configuration tab offers only those. `validateConfiguration` (`packages/core_ast/src/visitors/configuration_validator.ts`) reports unknown types, unknown or unfitting connectors, missing connections, connectors taken twice, dangling references, `maxCount`, and the `conflicts` of a catalogue. The legacy migrator maps legacy block types, field names, and values to the catalogue by `legacyBlockTypes`, `legacyKeys`, and `legacyIds`.
5. **Pre-Defined & Cloud-Saved Configurations + URL Parameters**:
   - Each manifest defines `presetConfigurations` (e.g., `standard`, `callibot2` with custom `chassis: { file: 'callibot2.svg', … }`, `festo_v2`). Logged-in users can also save custom configurations in the cloud (`/api/configurations`).
   - Opening `?loadSystem=<robotId>&loadConfig=<configName>` automatically switches to `<robotId>` and loads the matching preset or user configuration. This works for hidden platforms too, but not for disabled ones (see below).
   - `#share=<data>` opens a shared program (`apps/web/src/share/`): the share button next to the run button copies a link with the robot, the preset, the configuration if it differs from the preset, extra extensions, the simulation start (background, robot pose, obstacles) if changed, and the program without block IDs, as deflate-compressed, base64url-encoded JSON (`SharedProgramSchema` in `packages/protocol`). The link also names the robot and preset in `loadSystem` and `loadConfig`. It is loaded before the app mounts, then removed from the URL; `loadSystem` and `loadConfig` are set to the loaded robot and preset, so a reload keeps them, but not the shared program.
   - `?lang=<locale>` (e.g. `de`, `de-CH`) selects the UI language (`findSupportedLocale` in `packages/i18n`). Without it (or for an unsupported value), the first supported language of the browser's `navigator.languages` is used, then English.
   - `?tier=beginner` or `?tier=expert` selects the initial block level of the toolbox (`tierFromUrlQuery` in `apps/web/src/store/layout_slice.ts`); without it, or for another value, the beginner level is used.
   - Only English is bundled. Every other language is loaded on demand as separate chunks: its dictionary (`loadLocale` in `packages/i18n`) and Blockly's messages (`loadLabLocale` in `apps/web/src/blockly/blockly_locale.ts`). The app mounts once the initial language is loaded, and `setLocale` switches only after loading. Adding a language means adding its `SUPPORTED_LOCALES` entry (native name and flag emoji for the language menu) and `locales/<code>.ts` with its loader in `packages/i18n` and its `blockly/msg/<code>` loader in `blockly_locale.ts`. Block texts are referenced as `%{BKY_<KEY>}`, with the legacy lab's key names.

## Per-Deployment Platform Availability

`config/platforms.json` (schema `PlatformAvailabilityConfigSchema` in `packages/protocol/src/platform_availability.ts`) sets each platform to `visible` (listed in the robot selector), `hidden` (only loadable with `?loadSystem=`), or `disabled` (treated as unknown everywhere). `defaultVisibility` applies to every platform not listed under `platforms`; unknown IDs are rejected. The default robot is the first visible platform in selector order (else the first loadable one).

- `packages/platforms/src/availability.ts` holds the active configuration (all visible until `setPlatformAvailability` is called). `getPlatformManifest` / `getRequiredPlatformManifest` treat disabled platforms as unknown; `getVisiblePlatforms` feeds the robot selector and `/api/init`. `ALL_ROBOT_PLATFORMS` stays complete for block registration and the SVG scripts.
- **API**: `server.ts` reads the file (`loadPlatformAvailabilityConfig` in `apps/api/src/platform_config.ts`) and passes it to `buildFastifyApp`. Workflows and saves for disabled robots get a 404; their saved programs and configurations are left out of listings.
- **Web**: the Vite plugin `platforms-config` serves the file at `/platforms.json` in dev and copies it into `dist/` on build, where it can be replaced per deployment without rebuilding. `main.tsx` fetches it before loading the app (`apps/web/src/platform_config.ts`) and falls back to the copy built into the bundle.
- Both servers read `EDU_LAB_PLATFORMS_CONFIG` instead of the repository file when it is set.

## Blockly v11+ JSON / Legacy XML → AST → Non-Destructive Validation & Codegen

1. **Legacy XML Migration (`migrateLegacyXml` in `packages/core_ast/src/migrator/legacy_xml_migrator.ts`)**:
   - Zero-DOM recursive XML parser that converts legacy `<export>` or `<block_set>` XML (both `robConf_*` new-style and `robBrick_*` port-based configs) into Official Blockly v11+ `BlocklyWorkspaceState` + `ConfigurationModel`.
   - Legacy configurations leave out parts that are fixed on many robots (buttons, buzzer, display, the mBot's RGB LEDs and light sensor), so the converted configuration gets the built-in components of the robot's standard preset, unless it has one of the same type on the same connectors. Robots whose legacy programs name a part otherwise than its configuration (the mBot reads its built-in light sensor on port 6) have their values in `LEGACY_PROGRAM_PORTS`; values of every robot's legacy programs (e.g. the drive direction `BACKWARDS` of the blocks for a distance) are in `LEGACY_PROGRAM_VALUES`.
2. **AST Parsing (`parseBlocklyWorkspaceToAst` in `packages/core_ast/src/parser/blockly_json_to_ast.ts`)**:
   - Converts `BlocklyWorkspaceState` into `NepoProgram` AST while preserving `NepoSourceMeta` (`blockId`, `disabled`, `comment`, `collapsed`, `position`).
3. **Non-Destructive Configuration Validation (`validateProgramAgainstConfiguration`)**:
   - If a user modifies the robot configuration so that blocks already used in the program are no longer available in the toolbox, **blocks are never deleted from the program**.
   - Instead, validation returns `ValidationDiagnostic[]` containing the offending `blockId`. The UI attaches warnings directly to the offending blocks via `block.setWarningText(...)` and blocks running the program until they are resolved. Errors of the configuration itself (`validateConfiguration`, e.g. a motor on a sensor port or a port taken twice) have no block but name their components in `componentNames`: the Configuration tab marks those rows, an error toast shows them outside the tab, and they keep the tab open when the user tries to leave it.
   - **Disabled blocks**: a block with a `disabledReasons` entry (or `enabled: false` in legacy and older programs) is disabled, together with the blocks nested in it. A disabled statement or function is left out of the AST, so it is neither validated nor run, nor reported as working on the robot only. A disabled block in an input of an enabled block counts as an empty input. A call of a disabled function, or of one that isn't defined, is a `FUNCTION_UNDEFINED` error. `CONTROL_FLOW_NOT_IN_LOOP` is ignored, since the validator reports a break or continue outside a loop instead.
   - **Empty inputs**: the parsers fill an empty input with a placeholder whose `blockId` starts with `synthetic-` (`isEmptyInput`), and leave an input `undefined` only if the block, by its type, fields or `extraState`, has no such input. The validator reports a block with a placeholder or a disabled block in an input as a `MISSING_INPUT` error. The workspace shows it on the block only after a run was refused for that block (`isDiagnosticShown`), so blocks being put together show no warnings; the run is refused in any case. `apps/web/src/__tests__/missing_inputs.test.ts` creates every block of every robot with empty inputs to check that each is reported.
   - **Types** (`packages/core_ast/src/visitors/type_checker.ts`): `inferExprType` gives the type of each expression (`ANY` when unknown), and the checker knows the types each input accepts (one type, `PRIM` for Number, Boolean or String, or `ARRAY` for any list), following the legacy type checker. Sensor types can depend on the robot's codegen features (`TypeScope.features`): with `line-sides` (the mBot), a side of the line follower reads `BOOLEAN` instead of `NUMBER`. The validator reports a value of another type as a `TYPE_MISMATCH` error, and a change or append block with a variable of the wrong type as `VARIABLE_TYPE_MISMATCH`. In the editor, `apps/web/src/blockly/type_checks.ts` runs the same rules on the block being dragged and its target block, so a block that doesn't fit is refused. This happens only while dragging: loading a program and changing a variable's type never unplug a block, and the validator reports the mismatch instead. The variable dropdowns offer only variables of a fitting type.
4. **Target Code & Bytecode Generation**:
   - `generateTargetSourceCode(ast, config, manifest)` dispatches to `generatePythonSource`, `generateCppSource`, or `generateStackMachineBytecode` (for `json` targets).
   - Each manifest's `codegen` profile (`CodegenProfileSchema` in `packages/protocol/src/manifest.ts`) names the **runtime** the generated code calls (e.g. `calliope-mbed`, `arduino`, `micropython-mbed`, `pybricks`, `ev3dev`) plus the data in which robots of one runtime differ: optional `features` (e.g. `volume`, `sound-expressions`, the Calliope's `display-brightness`, or the SPIKE hub's `motor-regulation`, `imu-gestures` and `matrix-images`, or the mBot's `matrix-ports`, whose text, image, clear and set-brightness blocks name the LED matrix module by its port (the pixel blocks use the first one), which also decide which blocks and block fields the editor offers, see `packages/blocks/src/feature_blocks.ts`; with `timed-motors`, robots without wheel encoders such as the mBot ask for a time in ms in their drive, turn, curve and motor blocks, and the simulation runs the motors for that time), the Python `boardModule`, `pinNames`, `musicPin`, on-board `neopixel` LEDs, `powerEnablePin`, and `servoPins`. A firmware without floats (the BOOST Move hub) sets `integersOnly`: the Python generator divides with `//` and needs no rounding, validation reports decimals on their block (`DECIMALS_ON_ROBOT`, which doesn't stop the simulation), the toolbox drops the decimal-only blocks (`withoutDecimalBlocks`), and the simulation rounds divisions and sensor values down. Generators and their per-robot support checks branch on the runtime, never on robot IDs. Runtimes that name colours (EV3, SPIKE) accept only their own; `supportedColours(manifest)` lists them, and the colour block's picker offers exactly these. Each runtime belongs to one target language (`CODEGEN_RUNTIME_LANGUAGES`).
   - A component type of a hardware catalogue can list its `parts` (e.g. the Calli:bot's motors, LEDs and sensors); a configured component then serves the blocks of its parts.
   - The Calli:bot's parts are components on its onboard connectors (`MOTOR_L`, `U`, `IR_L`, `RGBLED_LF`, `LED_L`, `KEY_FL`, `SERVO_S1`, …), so the common motor, sensor, LED, key and servo blocks serve them. `codegens/callibot.ts` tells the Calliope generators which component is which part; they set up the Calli:bot's I2C bus (C++ `_cb*` functions, MicroPython `callibot2` module) only for programs that use one, and stop its motors at the end.
   - The Calliope's add-on modules are components too: the LED bar, 4-digit display, SHT31 humidity and moisture sensors on the Grove socket A1, and the TCS3472 colour sensor on the I2C socket A0. `codegens/calliope_addons.ts` tells the generators which modules a program uses, so that they set up only those, and finds components that use the Motion Kit's pins, which has no component of its own. The simulation runs these blocks only as stand-ins (`ROBOT_ONLY`).
   - The Python runtimes with much of their own code have their own module next to `python_visitor.ts`: `ev3dev_python.ts`, `pybricks_python.ts` and `spike_python.ts` (the two SPIKE firmwares, which share `hub_hardware.ts`), and `pybricks_ev3_python.ts` (the EV3 with Pybricks firmware, which shares the drive helpers of `pybricks_drive.ts` with SPIKE). Each sets up only the hardware a program uses and adds the helper functions it calls. On the EV3 with Pybricks, percent of full speed is the motor's own (`control.limits()`), readings are converted to the simulation's units (cm, RGB 0 to 255), the Enter and Escape keys are the center and back buttons (the back button also stops the program), and the EV3 pictures are drawn as rows of black pixels.
   - `generateStackMachineBytecode(ast, config)` emits `StackMachineProgram` (`{ ops }`) using `C` opcodes (`packages/protocol/src/opcodes.ts`). Motors and sensors are named by their configured ports, as the simulation knows them.

## SVG-Driven `<canvas>` 2D Simulation Pipeline

1. **Chassis SVGs (`chassis` in each manifest)**:
   - Each manifest with `hasSimulation` declares its `chassis: ChassisSvgAsset`: an asset file in `packages/platforms/assets/robot_chassis/` plus the anchor contract from `packages/platforms/src/svg_ids.ts` listing the exact XML `id` attributes it must contain (`chassis`, `wheelLeft`, `wheelRight`, `display`, `leds`, and `sensorMounts`). A `PresetConfiguration` may override it (e.g. Calli:bot 2).
   - `pnpm run validate:svg` checks the `chassis` of every platform and preset against its file.
   - Each chassis SVG states its real size as root `width`/`height` in cm, faces up (−y), and turns around the midpoint of its wheels (conventions in `svg_ids.ts`). `pnpm run generate:svg` parses the SVGs (`@xmldom/xmldom` + `svgpath`) and writes size, pivot, the convex chassis outline per robot (with the sensors of its default configuration), and the position of every sensor candidate element (its bounding box center, or that of its `<id>-indicator` element, if it has one) to the committed `packages/platforms/src/chassis_geometry.generated.ts`; `validate:svg` fails when it is stale. The simulator places each active sensor at its measured position and shows a colour sensor's color, or a pressed touch sensor, on its indicator, or else on the whole sensor element; a sensor's indicator lets a candidate be drawn with its mount (e.g. the Move hub's sensor arm). Ultrasonic sensors must state the direction they face by a `rotate()`/`matrix()` transform (`validate:svg` enforces it), from which their heading is measured. Touch sensors are pressed when their drawn shape (also measured) touches a wall or an obstacle; a blocked robot moves until it touches what blocks it.
   - The simulator collides robots as their chassis outline, rotated with the heading (`SimRobotFootprint`). Additional sensors should be drawn inside the chassis outline, since they don't change it.
   - The canvas draws each robot's chassis SVG at real size around its pivot, with unused sensor candidates removed (`apps/web/src/simulation/chassis_images.ts`).
   - A chassis `display` drawn as a group of LEDs shows the robot's LED matrix (`robotView.matrix`) in its colors: `generate:svg` measures which child is the LED at each row and column (`matrixCells`), and fails unless there are rows × columns children. Unlit LEDs keep the SVG's look, and so do all of them once the program has ended. A display drawn as one shape (the micro:bit board) shows nothing. The expert tier's display category has the legacy lab's LED blocks (`mbedActions_display_setPixel`, `_getPixel`, `_setBrightness`, `_getBrightness`), with brightness 0 to 9 and x (column) and y (row) from 0 at the top left; LEDs outside the display are ignored and read as off. Set brightness dims the whole display without changing its LEDs, so get pixel still reads their own brightness; get brightness reads it back; only the Calliope's C++ (`display-brightness` feature) and the simulation have it. Pybricks can't read its display, so a program that reads pixels shows everything through a generated `Screen` wrapper of `hub.display` that remembers each pixel's brightness (text leaves the display dark, an animation its last image); other programs use `hub.display` directly.
2. **Cardinality-Based Sensor Placement (`resolveActiveSvgSensors` in `packages/simulator/src/engine/sim_scene.ts`)**:
   - SVGs pre-place candidate sensor elements (e.g., `sensor-ultrasonic-center`, `sensor-ultrasonic-left`, `sensor-ultrasonic-right`, `sensor-ultrasonic-rear`).
   - Based on the count `1..N` of configured sensors of each type in `ConfigurationModel`, `cardinalityMap[count]` activates the corresponding SVG element IDs (e.g., `1` → `center`; `2` → `left` + `right`) and hides unused candidate elements. A sensor type without mounts of its own may share another type's (`SHARED_SENSOR_MOUNTS`, e.g. the HiTechnic colour sensor on the colour sensor's).
3. **Kinematics**: Differential-drive velocity and turn rate scale dynamically with the user-configured `wheelDiameterCm` (`WHEEL_DIAMETER`) and `trackWidthCm` (`TRACK_WIDTH`).
4. **Robot View (`robotView` in each manifest)**: The SIM drawer's floating robot window shows the robot's front view, an SVG from `packages/platforms/assets/robot_views/` shown with its root `viewBox`. The view names SVG element IDs: LEDs (with their port in `leds[port]`), which take the LED's color with a glow while lit, or their own `color` for LEDs of one color (the ROB3RTA's white belly LEDs); pins (`pins`), which a stationary board (`boardSimulation`) senses as touched while held, e.g. the ROB3RTA's touch pads; buttons, which set the `keys` sensor of their ports while held; a text display `<g>`, which also draws the robot's predefined pictures, given as SVG path data by name in `display.pictures` (e.g. the EV3's); and an LED matrix group with one element child per LED, ordered by position in the browser (text scrolls as on the robot, and the program waits for it). `validate:svg` checks the IDs and that the matrix group has `rows × columns` children. The matrix also sets the editor's matrix image block: it has `rows × columns` pixels (at most 10 rows and 16 columns, e.g. the mBot's 16 × 8), with a vertical toolbar on the right: a brightness brush only if the matrix is `dimmable` (robots without a matrix get 5 × 5 on/off pixels), then one button per row for the actions in `IMAGE_TOOLBAR_ACTIONS` (clear, invert, mirror, flip; every action is also in the block's context menu). The pixels use the `--edu-image-pixel-off`, `-on`, and `-ring` tokens, mixed by brightness. Everything else follows the matrix size too: the parser sizes an image by its `P<column><row>` fields (the row has one digit), and the generated code (via `CodegenOptions.matrix`, filled by `generateTargetSourceCode`) and the simulation fit images to the matrix with `fittedImage`, cropping them or filling them up with dark pixels; the helpers' code (e.g. `set_pixel` and `shift_image` of the SPIKE, `_setPixel` of the Calliope and the mBot) writes the size as `{rows}`, `{columns}` and `{shift}`, replaced by `sizedMatrixCode`. The simulation centers its 5 rows high font vertically on taller matrices. Only the predefined images are 5 × 5, so only robots with a 5 × 5 matrix offer them (`requiresLedMatrix` with a `size`). To add a view, give the SVG elements IDs and list them with their ports in the manifest's `robotView`.
5. **Sound**: The sound blocks set `actions.sound` in the VM, a list of tones, and the program waits until they have ended, as on the robots. `simulation_engine.ts` plays them with Web Audio (`sound_player.ts`) at the robot's volume, or not while its speaker is off. `soundFiles` (`packages/protocol/src/sounds.ts`) lists the sounds that the "play file" block offers for each runtime, and `robotSound` (`packages/simulator/src/engine/sounds.ts`) turns them into tones: the EV3's system sounds, the Edison's tunes, and the melodies and sound expressions of the mbed boards. The TXT 4.0's recordings are robot-only. The "say" blocks set `actions.speech`, and `speech_player.ts` speaks it with the browser's Web Speech API, in the language of the "set language" block or else of the UI. It only takes voices with `localService`, so that no text leaves the device. Of these, it prefers eSpeak's, since the ev3dev robot speaks with eSpeak. The program waits for the end of the text, which `say` in `simulation_engine.ts` tells the VM (`setSpeechEnd`). Without a local voice, as in Chrome on desktop Linux, or with the volume at 0, it waits for the estimated time instead (`speechDurationMs`), and a toast explains a missing voice.
6. **Serial monitor**: The block "show on Serial Monitor" (`SerialWriteActionStmt`) pushes each line to `actions.serialOutput` in the VM. `publishSerialOutput` in `simulation_engine.ts` moves them into the store every frame (`serial_monitor_slice.ts`, the newest `SERIAL_LINE_LIMIT` lines), together with the robot's output (see below), and the "Serial monitor" drawer (`apps/web/src/serial/`) lists them with their source and a marker for each run. The simulation keeps running while that drawer is open, unlike behind the other drawers. Its tab has a dot for lines that arrived while it was closed. Robots whose link doesn't pass output on (`robotSendsNoOutput`) get a hint that only the simulation's output appears.

## Direct Browser Hardware Connectivity (`packages/hardware_web`)

- Each manifest lists its `transports` in order of preference. A transport kind can have a browser
  driver (`HardwareTransportDriver` in `packages/hardware_web/src/transport.ts`), registered in
  `connection_manager.ts`. A driver connects from the play button's click, sends and starts a
  program, stops it, and reports a lost device, whether a program runs and what it prints. A driver
  without `reportsProgramEnd` leaves the robot ready for the next program at once. Its
  failures are `HardwareError`s with a closed `HardwareErrorCode`, which the lab shows as
  `HARDWARE_ERROR_<code>`. The browser APIs are typed in `web_bluetooth.ts`,
  `web_serial.ts`, `web_usb.ts` and `web_hid.ts`, as the DOM typings lack them.
- Drivers so far:
  - **`webble-pybricks`** (`drivers/pybricks_ble.ts`, `spikePybricks`): the Pybricks protocol over
    GATT, ported from the legacy lab, for Pybricks firmware 3.2 or later. The protocol itself
    (`pybricks_protocol.ts`, shared by every Pybricks transport) writes the `.mpy` program in
    chunks of the hub's write size, starts it again without writing when it is unchanged, and
    follows the hub's status and stdout events.
  - **`webserial-pybricks`** (`drivers/pybricks_serial.ts`): the same protocol over a serial port,
    as the EV3 with Pybricks 4.1 or later speaks it over USB and, once paired, over Bluetooth
    RFCOMM. One port chooser offers both: the USB filter and the RFCOMM service class. Each
    message is a frame in the SPIKE variant of COBS (`pybricks_cobs.ts`, ported from the
    firmware), whose first byte is its type: commands carry a tag that the hub's response echoes,
    reads fetch the device name and capabilities, and events flow once the lab subscribes. The hub
    answers one command and one read at a time, so the driver queues them. A port the user
    allowed before is opened without asking if it is the only one.
  - **`webserial-repl`** (`drivers/micropython_repl_serial.ts`, `spike`): runs the source in the
    MicroPython raw REPL and reads its output; Ctrl-C stops it. Browsers don't tell why a port can't
    be opened (in use, or no access on Linux), so `PORT_OPEN_FAILED` covers both, and on Linux a
    dialog links to the transport's `linuxAccessUrl`. Before the first program it imports the
    transport's `firmwareModule`, so that it can refuse unsupported firmware (`CAPABILITIES`).
    Before each program and some time after it, it reads the voltage of the transport's `battery`.
    Only transports with `rawRepl: true` use it, as the `mbot2` speaks another protocol on its
    serial port.
  - **`webusb-daplink`** (`drivers/daplink_usb.ts`; Calliope mini, micro:bit, Joy-Car) and
    **`webhid-daplink`** (`drivers/daplink_hid.ts`; Calliope mini 1.x, preferred): write the HEX
    file to the board and restart it. The board is open only while flashing. Only transports with
    the vendor ID 0x0d28 use them, as the Edison V3 is no DAPLink.
    - DAPLink's vendor commands (`daplink_protocol.ts`) stream the file to the interface chip, which
      flashes it. They work with every chip, and are what WebUSB uses.
    - Over WebUSB (`daplink_usb_transport.ts`), the packets go over the bulk endpoints of the vendor
      interface or, in older firmware, over control transfers. The Calliope mini 1.x only has the
      latter, which take 6 ms per packet. Over WebHID (`daplink_hid_transport.ts`), the same packets
      take 1 ms if the next one is sent before the answer to the last one arrives. Browsers without
      WebHID, such as Chrome on Android, use WebUSB. The user grants each of them access separately.
    - Packets that follow a refused one are refused as well; their answers are read before the
      stream is closed, and the first error is reported. WebHID tells no serial numbers, so a board
      that reconnects is recognized by its kind.
    - Over WebHID, the driver writes the flash memory of an nRF51 itself (`nrf51_flash.ts`) with
      CMSIS-DAP's commands (`swd_link.ts`): it erases the chip, writes the pages that aren't empty
      and the UICR, reads them back and resets the chip with its reset pin, which ends the debug
      mode. That takes about half the time of the flash commands, as the HEX text is longer than its
      data, and works with firmware before 0247, which has no flash commands. If an answer gets lost
      or a transfer fails, the driver opens the board again and starts over once, and
      then uses the flash commands, as for other chips.
    - Over WebUSB, firmware before 0247 can't be used (`INTERFACE_OUTDATED`), as it lacks the
      interface. The Calliope mini 2.x has a J-Link instead of DAPLink. For those boards, a dialog
      (`transport_unsupported_dialog.tsx`) offers the HEX file to copy to the board's drive.
    - The server merges the HEX files of C++ programs into records of 32 bytes, the most that
      DAPLink takes, to have fewer packets to send.
    - The "done" status of a write has another number since DAPLink 0254, and only a write reports
      HEX errors. A transfer that was cut off leaves the board's stream open, so a refused open is
      repeated after a close.
    - A board that the user granted access to before is used without asking, if it is the only one.
      After Disconnect or a change of the platform, the next connection asks, so that another board
      can be selected.
- **STK500v1** (`webserial-stk500`, `drivers/stk500_serial.ts`): flashes AVR boards whose
  transport names their bootloaders (`stk500`: baud rate, signature, page size, flash below the
  bootloader), so far the mBot, the Arduino Uno and the Arduino Nano. It resets the board into its
  bootloader with DTR and RTS, as avrdude does for the Arduino Uno, and takes the first bootloader
  that answers at its baud rate: a Nano has Optiboot (115200 baud) or the older ATmegaBOOT (57600
  baud, 2 KB less flash). It then checks the signature and the program's size, writes and reads
  back every page, and leaves the bootloader, which starts the program. The port is only open
  while flashing.
- **ProgBob** (`webserial-progbob`, `drivers/progbob_serial.ts`, messages in `stk500v2.ts`):
  flashes the ROB3RTA and the BOB3 through nicai-systems' ProgBob, an ISP programmer that speaks
  STK500v2 over USB serial, if the transport names the chip (`isp`: the signatures of its variants,
  page size, flash). It enters ISP
  mode, checks the signature, erases the chip (which clears the EEPROM too), writes and reads back
  the program, and leaves ISP mode, which starts it; a failure leaves it too. The erase polls the
  chip until it is ready: with a fixed wait, the ProgBob lost the first word of the next write. A
  robot that doesn't answer the programmer is `TARGET_NOT_RESPONDING`, another chip `WRONG_TARGET`.
- The other transport kinds have no driver yet: `webserial-bossa`, `webserial-esptool`, `webble-wedo`, `webble-uart`,
  `webaudio-edison`. `token-daemon` goes through the lab server
  (`/rest/pushcmd` and `/rest/download` in `RobotCommunicator`).
- **`.mpy` bytecode**: programs of `python-mpy` robots are compiled in the browser by
  `apps/web/src/hardware/mpy_compiler.ts` with the WebAssembly build of mpy-cross (ABI v6, npm
  `@pybricks/mpy-cross-v6`), whose `.wasm` Vite serves from the lab's origin.
- **MicroPython `.hex`** (`mbed-hex-merge`: micro:bit V1/V2, Joy-Car, Calliope mini V3): the
  server embeds the program into the board's MicroPython runtime image
  (`apps/compiler_workers/src/micropython_hex.ts`). On V1 it goes into the script block at
  0x3E000, on the nRF52833 boards into the filesystem as `main.py`. For the Calliope V3,
  `from <library> import …` lines are replaced with the library's source (`callibot2`, `sht31`,
  `tcs3472`, `tm1637` in `resources/micropython/libraries/`), so the program is one file.

- **Calliope C++** (`mbed-calliope`: Calliope 1.x and 2.x): the server compiles the program with
  `arm-none-eabi-g++` 9.2.1 (`apps/compiler_workers/src/calliope_cpp.ts`) and merges it with the
  Bluetooth softdevice and the bootloader settings. The `calliope2016` has its own library set,
  `calliope2017` links the variants with the Bluetooth services. The libraries are unpacked from
  `resources/calliope/` (built locally by `scripts/pack_calliope_sdk.sh` or during the compiler
  worker's Docker build, not committed to Git) into `apps/compiler_workers/.cache/` on first use.
  The compiler is taken
  from `ARM_GCC_BIN_DIR`, `.cache/toolchain/` or the `PATH`. A failed compile tells why
  (`CompileError`), e.g. `TOO_LARGE` for programs that overflow the RAM or reach into the
  bootloader. `pnpm --filter @edulab/compiler-workers run test:compiler` compiles the generated
  code of the legacy lab's test programs for each board; run it after changing the C++ generator.
- **AVR C++** (`avr`: robots with an entry in `AVR_TARGETS` of `@edulab/platforms`, so far the
  mBot, the Arduino Uno, the Arduino Nano, the ROB3RTA and the BOB3): the server compiles only the program
  with `avr-g++` 7.3.0 and the target's defines (`apps/compiler_workers/src/avr_cpp.ts`), and links
  it against the libraries prebuilt in `resources/avr/<sdk>.tar.zst` (built locally by
  `scripts/pack_avr_sdk.sh` or in the worker's `Dockerfile`, not committed to Git), whose folders
  under `libraries/` are the include paths, and the Arduino core if the pack has one.
  `scripts/pack_avr_sdk.sh <sdk|all>` builds the packs: `mbot` with Makeblock's libraries, `arduino_uno`
  and `arduino_nano` with those of the parts wired to an Arduino's pins (the Nano's with its eight
  analog inputs), and `rob3rta` and `bob3` with only EDU Lab's library for the robot
  (`apps/compiler_workers/libraries/nibo/`, which both share, joined with `libraries/<sdk>/` in one
  folder), whose `main()` takes the place of the core's. Their HEX files start with the records by
  which nicai-systems' upload tool recognizes the robot. A program
  that needs more flash than the target leaves for programs (`flashBytes`: below the bootloader,
  or all of it for ISP), or whose variables leave less than 256 bytes of RAM for the stack, is
  `TOO_LARGE`. Compiler output names files without the server's folders. The compiler is taken from `AVR_GCC_BIN_DIR`, `.cache/toolchain/` or the `PATH`.
  The other AVR robots get a stand-in HEX and download their source.

The lab compiles programs of these `.hex` families on the server (`server_compiler.ts` in
`apps/web/src/hardware/`), both for the driver and for downloads, with the `compilenative` workflow,
so that edited code is compiled too. Compiler errors are shown in a dialog.

### Compiler worker

C++ programs can include any file their compiler can read, so a public server must not compile
them itself. With `COMPILER_WORKER_URL` the API sends them to a compiler worker
(`CloudHttpCompilerRunner`); without it, the API refuses C++ programs by default and compiles
in-process only when started with `--dev` or `EDU_LAB_ALLOW_LOCAL_CPP=true`. Programs that
only get embedded into a runtime image stay in the API.

The worker (`worker_server.ts`: `POST /compile`, `GET /health`) runs rootlessly (`USER 1000:1000`,
all capabilities dropped) in a read-only container with the toolchain and the libraries, without
user data or database secrets. It compiles one program at a time (run multiple replicas for
concurrency), each for at most 10 s total:

```bash
podman build -f apps/compiler_workers/docker/Dockerfile -t edu-lab-compiler .
podman network create --internal edu-lab-compiler
podman run -d --name edu-lab-compiler --network edu-lab-compiler --read-only \
  --user 1000:1000 -e COMPILER_WORKER_SECRET="<random-32+-char-secret>" \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m --cpus 2 --cap-drop ALL \
  --security-opt no-new-privileges --memory 1g --pids-limit 128 edu-lab-compiler
```

The internal network reaches no other host; the API's container joins it and gets
`COMPILER_WORKER_URL=http://edu-lab-compiler:8080` and the matching `COMPILER_WORKER_SECRET`.
Docker takes the same options.

The toolchain versions are pinned in the `Dockerfile` and README.md, the library versions with
their SHA-256 in `scripts/pack_avr_sdk.sh` and `scripts/pack_calliope_sdk.sh`. avr-gcc follows the
version that Arduino's package index pairs with the latest AVR core, against which Arduino
libraries are tested. The Arm GCC is the one the prebuilt Calliope libraries were built with: GCC
16 no longer links their context switch, whose assembly doesn't mark its functions as Thumb code.
After an update, rebuild the packs, compare the program sizes in `test:compiler` with those
before, and flash a program per board.

### Robot link and the play button

There is no Connect button. The play button takes the first of the robot's transports that the
browser can use (`WebHardwareConnectionManager.pickTransport`): one with a driver, or the token
daemon. A robot that lists a driver before the daemon falls back to the daemon in browsers without
that driver's API. If the robot has drivers but the browser supports none and there is no daemon,
a dialog lists them with the API each needs and offers the download instead. Robots without either
download the program file.

The robot link (`RobotLink` in `apps/web/src/store/robot_link_slice.ts`) records whether it goes
`via` the daemon or a direct driver, so the status dot, its disconnect action and the stop button
work for both. Direct links live in `apps/web/src/hardware/direct_link.ts`. Drivers that read
the program's output send it as `output` events, which the serial monitor shows after a marker for
each run; when the output ends with a Python traceback, its last line is also shown as a toast.
Daemon links send no output. The drivers that read it:

- Pybricks and the MicroPython raw REPL: what the program prints, over their own protocols.
- STK500: after the flash, it reopens the port at `ARDUINO_SERIAL_BAUD_RATE`, which resets the
  board once more, and reads it until the next flash or the disconnect.
- DAPLink: after the flash, it polls the firmware's UART bridge (vendor commands `0x82` and `0x83`)
  at `MBED_SERIAL_BAUD_RATE`. Firmware without the bridge sends a `noOutput` event, which the
  serial monitor shows once as a marker.

Token-daemon flow, after the legacy lab's `RobotCommunicationData`:

1. The daemon shows an 8-character code and sends `register` to `/rest/pushcmd`. The server holds
   the request for up to 300 s, until the user approves the code.
2. Play without a link opens the connect dialog. It sends the code and the selected platform to
   `POST /api/robot/token`.
   - The server rejects a code no robot is waiting with (`NO_ROBOT_WAITING`, 404).
   - It rejects a robot whose `robot`/`firmwarename` don't match the platform (`WRONG_ROBOT_TYPE`,
     409, using the legacy `checkRobotMatchesClient` rules). The robot then keeps waiting.
   - On approval the held `register` gets `repeat`, and the dialog continues the run.
3. Each `push` is held for up to 10 s. A program queued with `runnative` and the token answers it
   with `download`, and the robot counts as busy until its next `push`, which carries
   `nepoexitvalue`.
4. The web app polls `GET /api/robot/status?token=` every 2 s. An idle robot that hasn't polled
   for 11 s reads as `disconnected`.
5. `POST /api/robot/disconnect` answers the robot's pending or next request with `abort`. So does an
   unknown token, e.g. after a server restart, since sessions are kept in memory only.

The status dot in the robot pill (`robot_link_indicator.tsx`) shows the link: grey ring (none),
pulsing amber (waiting), green (connected), green with a spreading ring (program running), red
(lost). Its popover has the brick name, battery and Disconnect. When the daemon sends
`batterytype` (or a driver the type with the voltage) and the manifest's `batteryVoltages` has a
range for that type, the battery shows a charge gauge estimated from the voltage; otherwise, just
the voltage. The token is kept in `sessionStorage`, so a reload keeps the link.

## AI Chat Buddy "Eddi" (`apps/api/src/chat`, `apps/web/src/chat`)

The chat drawer lets children ask about their program, robotics and the lab. Eddi explains and shows blocks to drag onto the workspace; it never changes the program. The design and its decisions are in `docs/plans/ai_chat_buddy.md`, the data protection assessment in `docs/legal/ai_chat_dpia.md`.

- **Program text form (DSL)**, `packages/core_ast/src/dsl/`: the model reads and writes programs as Python-like text of the Blockly block tree. `printDslProgram` numbers each statement (`#7`) for references; `parseDsl` turns snippets into Blockly block states, accepting only blocks the robot offers, filling in the toolbox defaults and deriving every mutator's `extraState`; `printDslSignatures` lists the toolbox blocks for the prompt. Block names are the types with family prefixes trimmed (`trimBlockType`). The shapes of all blocks come from `blockSpecs` in `packages/blocks`, which a web test compares with Blockly's registry.
- **Server**: `POST /api/chat` (`ChatRequestSchema`/`ChatResponseSchema` in `packages/protocol/src/chat.ts`). The client sends configuration, program, active extensions (with the neural network while xNN is active), language, message and history; the server adds only how the user is logged in (not, own account or group member; never the age), and keeps no conversations. `buildChatPrompt` assembles persona, DSL rules and the lab's state as a marked data section. Answers are split into text, block snippets, UI references (`[[ui:<id>]]`, a closed `ChatUiId` set) and block references (`[[block:<n>]]`); unreadable snippets are re-asked once, then dropped. Rate limits per session and per HMAC of the IP live in memory (daily secret); daily and monthly token budgets in `chat_usage`; ratings are counted in `chat_feedback`. Logs hold metadata only. Bump `CHAT_PROMPT_VERSION` when the prompt changes, and run `pnpm --filter @edulab/api run chat:eval` against the model first.
- **Web**: the drawer appears when `/api/init` reports `chat.enabled`. Disclaimer, avatar and session ID live in `sessionStorage`, the conversation only in the store. Snippets are read-only Blockly previews; dragging or "Add to workspace" appends them to the program workspace (`getLabWorkspace()`) and declares their variables.
- **What Eddi knows of the UI**: the elements it can name are the closed `ChatUiId` set (`packages/protocol/src/chat.ts`), shown by `apps/web/src/chat/chat_ui_elements.ts` (icon, label) and described for the model in `apps/api/src/chat/ui_elements.ts`. Account rules are in `ACCOUNT_RULES` in `prompt_builder.ts`. The scope:
  - **Covered in full**: every top-level element of the lab. That means the top bar (Lab, Tutorials, Gallery, robot picker, login and account menu, language); the tabs (the program's name box with its save and open menu, Robot Configuration, xNN); the right-hand drawers (simulation, code, serial monitor, extensions) with their buttons; the toolbox; and the run and share buttons.
  - **Covered only in outline**: the account page. Eddi knows that it exists, how to reach it and what each section holds, but not its buttons and lists.
  - **When the UI changes**: when a change adds, moves, renames or removes an element in that scope, or changes what it does, update its description, add or drop its `ChatUiId` in all three files, adjust `ACCOUNT_RULES` where it mentions the element, and bump `CHAT_PROMPT_VERSION`.
- **Debug tools** (opt-in test/dev instances via `--dev`, `chat.debug`, or `EDU_LAB_CHAT_DEBUG=true`): runtime-activated token counts, raw answers, prompts, top-bar warning badge, 16+ consent gate with production Lab link, `/privacy` addendum, PII-redacted exchanges with 30d/90d retention sweep in the `chat_debug_feedback` table; see [chat_debug.md](chat_debug.md).
- **Deployment**: `config/chat.json` (`ChatConfigSchema`, override with `EDU_LAB_CHAT_CONFIG`) sets `enabled`, `access`, named OpenAI-compatible `providers` (each with `baseUrl`, `apiKeyEnv`, the environment variable holding its key, the `currency` it bills in, `timeoutMs`, `temperature`, and its named model `configs`, each with the API's `model` ID, `maxOutputTokens`, the `inputCostPerMillion` and `outputCostPerMillion` token prices and, if lower, the `cachedInputCostPerMillion` of input tokens read from the provider's cache, optionally its own `temperature`, and for a reasoning model `reasoningEffort`, whose `none` keeps thinking from using up the output tokens; several may use one model with different settings), `chatModel` and `judgeModel`, each a `<provider>/<config>`: the model the server answers with, and the one that grades `chat:eval` answers (`--judge-model` picks another; `none`, the default, runs only static checks; see docs/chat_debug.md), `historyTokenBudget`, `limits` and `budget`. Each request's `chat_request` log line has its `cachedInputTokens` (as the provider reports them) and its `cost` and `currency` at the prices of the time, and so do the dev server's kept exchanges, so spending stays known after a price changes or a config is removed. `--chat-model <provider>/<config>` (or `EDU_LAB_CHAT_MODEL`) makes the API use another model configuration, and `chat:eval --chat-model a/x,b/y` compares several. The chat stays off if the provider's key is missing. `access: "login"` offers it only to logged-in users, own accounts and group members alike; per-account quotas don't exist yet, so the IP limits apply to them too. Behind a reverse proxy, set `TRUST_PROXY` (`true`, or comma-separated proxy IPs/CIDRs) so the IP limits see the client's address from `X-Forwarded-For`, not the proxy's.

## Neural Networks (xNN) (`packages/core_ast/src/neural_network`, `apps/web/src/extensions/neural_network`)

A program can carry a small feed-forward neural network in its top-level `neuralNetwork` field, edited in the xNN tab and used by the blocks of the Neural Network category. One isomorphic engine runs it in the simulator, and the Python and C++ generators emit it as globals and a `____nnStep()` function. The model, legacy import, validation, tab and platform support are in [neural_networks.md](neural_networks.md).

## 100% Client-Side MakeCode (`pxt`) Extension Loader (`packages/extensions_pxt`)

- `loadMakeCodeExtensionFromFiles(files)` requires `pxt.json` + `edulab.json` in the extension root.
- Missing metadata (`version`, `description`, `license`) in `edulab.json` is inherited automatically from `pxt.json`.
- Parses `.ts` `//%` comments (`blockId`, `block`, `subcategory`, `advanced`, `defl`, enums) and `_locales/<lang>/*-strings.json` entirely in the browser, registering Blockly blocks and toolbox categories on the fly.

## Accounts, Groups & Cloud Programs (`apps/api/src/auth`, `apps/web/src/account`)

Logging in is optional. Own accounts sign up with a name and password; a verified email unlocks password reset and teacher groups, whose members log in with a class code and a picture password. Teachers offer programs and configurations to their groups as templates. Logged-in users' programs are autosaved as a draft, and each changed run adds a version; versions and configurations point to a deduplicated content store, keyed by the hash of a canonical program form and swept daily. One `HttpOnly` session cookie, set only at login, so a reverse proxy must pass the browser's `Host` through and answer the SPA paths `/privacy`, `/verify`, `/reset` and `/join/<class code>` with `index.html`. Details, limits, routes and deployment settings are in [user_accounts.md](user_accounts.md).

## Database & Zero-Downtime Legacy Password Migration (`apps/api`)

- **Dual Driver & Auto-Migrator (`apps/api/src/db/client.ts`)**: Uses `pg.Pool` when `DATABASE_URL` is `postgres://...` (AWS RDS / GCP Cloud SQL) and embedded `@electric-sql/pglite` (`memory://` or `./.local-data/pgdata`) for local dev and tests. On connection startup, `createDatabaseClient()` automatically applies committed Drizzle migrations from `apps/api/drizzle/` (generated from `apps/api/src/db/schema.ts` via `pnpm run db:generate`).
- **Password Chaining (`apps/api/src/auth/password.ts`)**: `migrate_legacy_db.ts` wraps legacy salted SHA-1 hashes (`<16-hex-salt>:<40-hex-sha1>`) into `scrypt-over-sha1` without requiring plaintext passwords, then transparently upgrades accounts to direct `scrypt` on first login. The migrator marks an activated account with an email as verified, imports each program as a draft with one `import` version, and skips groups, their members and the members' programs.
