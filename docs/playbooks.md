# Playbooks for Common Tasks

## A. Adding a New Robot Platform

1. **Robot ID**: Add the ID to `ROBOT_IDS` in `packages/protocol/src/robots.ts`.
2. **Manifest**: Add a `RobotPluginManifest` entry with `presetConfigurations`, `transports`, `codegen`, `hardware` (unless its configuration is `fixed`), and `programmingBlocks` to its family's file in `packages/platforms/src/manifests/`, building presets, components and common transports with `packages/platforms/src/manifest_builders.ts` and listing how variants of a family differ in a table (or create a new `<family>.ts` exporting `<FAMILY>_PLATFORMS` and register it in `manifests/index.ts`). The new platform gets the `defaultVisibility` of `config/platforms.json` unless it is listed there.
3. **Codegen**: Set the manifest's `codegen` profile: the runtime of an existing robot whose generated code fits, plus its features and data such as pin names, on-board RGB LEDs, a power-enable pin, or servo pins (see `FESTO_VARIANTS` in `festo.ts`). Only a robot with a new runtime needs a new value in `CodegenRuntimeSchema` and its branches in `packages/core_ast/src/visitors/codegens/{python,cpp,java,aseba}_visitor.ts`.
4. **Hardware catalogue**: List the robot's connectors with their capabilities and the configurable component types with their slots (see "Hardware Catalogues & Connections" in `docs/architecture.md`), using the builders in `packages/platforms/src/hardware.ts`. Every preset must validate without errors. A new platform has no legacy configurations to import, so it needs no `legacyBlockTypes`, `legacyKeys`, or `legacyIds`.
5. **Compiler**: If the robot needs a `compilerFamily` that `LocalProcessCompilerRunner` in `apps/compiler_workers/src/index.ts` doesn't know, add it there. A compiler that can read the server's files (e.g. through `#include`) also goes to the compiler worker (`WORKER_FAMILIES`, `worker_server.ts`).
6. **Texts and docs**: Add the English texts of its transports, presets and connectors to `packages/i18n/src/locales/en.ts` (a test requires every key), and the robot to the table in `docs/robot_platforms.md`.
7. **Verify**: Every robot needs chassis geometry, also without a simulation, so run `pnpm run generate:svg`, then `pnpm run validate:svg && pnpm run typecheck && pnpm run test`.

## B. Adding / Modifying Simulation Support or Custom Preset Chassis SVGs

1. **SVG Contract**: Add or update element IDs in `packages/platforms/src/svg_ids.ts`.
2. **SVG Asset**: Add or edit the SVG in `packages/platforms/assets/robot_chassis/`, ensuring every required `id="..."` attribute is present and its real size is set in cm, and reference it from the manifest's (or a `PresetConfiguration`'s) `chassis`.
3. **Robot view**: A front view of the robot, with its LEDs, display and buttons, goes to `packages/platforms/assets/robot_views/` and the manifest's `robotView`; `validate:svg` checks its element IDs too.
4. **Kinematics**: A robot that moves other than on a differential drive (`kinematics` in the manifest) needs its motion in `packages/simulator/src/engine/` first; omnidrive is not simulated yet.
5. **Validate**: Run `pnpm run generate:svg`, `pnpm run validate:svg`, and `pnpm --filter @edulab/simulator run test`.

## C. Adding / Modifying a Block, Sensor, or Actuator

1. **AST**: Add or extend the variant in `NepoExpr` or `NepoStmt` (`packages/core_ast/src/ast/nodes.ts`) and list its inputs in `ast/children.ts` (typecheck enforces it), so the validator reaches nested blocks.
2. **Parser & Visitors**: Add a parser entry for the block type to its category module in `packages/core_ast/src/parser/blocks/` (values, lists, control, sensors, functions, actions). Then handle the node in `validator_visitor.ts` if it needs checks, `stack_machine_visitor.ts`, and the target language visitors (`python_visitor.ts`, `cpp_visitor.ts`, `java_visitor.ts`, `aseba_visitor.ts`). A generator that cannot translate the node yet must list its kind in its `*_UNSUPPORTED_KINDS` (typecheck enforces one or the other); the validator then reports the block as an error instead of generating no code. For changes to the Calliope's C++, run `pnpm --filter @edulab/compiler-workers run test:compiler` with the Arm toolchain installed (see `README.md`). A block without a parser entry is kept as an unknown node and shown with a warning. Blocks that only some robots support are checked against the robot's `codegen` profile by `pythonSupports` (`codegens/python_robots.ts`), `cppSupports` (`codegens/cpp_visitor.ts`), `javaSupports` (`codegens/java_visitor.ts`), and `asebaSupports` (`codegens/aseba_visitor.ts`).
3. **Toolbox & UI**: Add the block definition to its category in `apps/web/src/blockly/blocks/` and its `BlockPlacement` (with `tier`, `category`, optional `subcategory`, and `availabilityRule`) in `packages/platforms/src/common_blocks.ts`. Tests fail for a placement without a parser entry or a Blockly definition.
4. **Configurable component**: For a new sensor or actuator that users configure, add its type, and any new capability or connection key, to the enums in `packages/protocol/src/manifest.ts`. Add its `ComponentTypeDef` to the `hardware` of each robot that supports it, with the capabilities its slots require, and add `COMPONENT_<type>` and any new `CONNECTION_<slot>` texts to `packages/i18n/src/locales/`.

## D. Adding a Browser Driver for a Transport

1. **Driver**: Implement `HardwareTransportDriver` (`packages/hardware_web/src/transport.ts`) in `packages/hardware_web/src/drivers/<name>.ts`. `connect` asks the user for the device, so the play button's click must reach it without an `await` before. Report failures as `HardwareError` with a `HardwareErrorCode`, and the robot's own events (`running`, `output`, `disconnected`) through `DriverEvents`. Take the browser API as a constructor argument (as `browserBluetooth` and `browserSerial`), so tests can pass a fake device.
2. **Registration**: Add the driver to `DRIVERS` in `connection_manager.ts`, with `accepts` if only some robots with this transport kind can use it (as the raw REPL). `pickTransport` then prefers it over the robot's later transports, and `requiredBrowserApi` says which browser API it needs.
3. **Payload**: The play button sends the source, or compiled bytes for compiler families the browser compiles (`compilesInBrowser` in `apps/web/src/hardware/hardware_runner.ts`).
4. **Texts**: A new error code needs its `HARDWARE_ERROR_<code>` text in `packages/i18n/src/locales/`.
5. **Verify**: Test the protocol against a fake device in `packages/hardware_web/src/__tests__/`, and the lab's flow with a fake driver (`registerDriver`) as in `apps/web/src/__tests__/direct_link.test.tsx`. Then try it with the real robot in Chrome.
