# Playbooks for Common Tasks

## A. Adding a New Robot Platform

1. **Robot ID**: Add the ID to `ROBOT_IDS` in `packages/protocol/src/robots.ts` (and to a robot group there, if it belongs to one).
2. **Manifest**: Add a `RobotPluginManifest` entry with `presetConfigurations`, `transports`, `configBlocks`, `hardware` (unless its configuration is `fixed`), and `programmingBlocks` to its family's file in `packages/platforms/src/manifests/` (or create a new `<family>.ts` exporting `<FAMILY>_PLATFORMS` and register it in `manifests/index.ts`). The new platform gets the `defaultVisibility` of `config/platforms.json` unless it is listed there.
3. **Codegen**: Set the manifest's `codegen` profile: the runtime of an existing robot whose generated code fits, plus its features and data such as pin names, on-board RGB LEDs, a power-enable pin, or servo pins (see `FESTO_CODEGEN` in `festo.ts`). Only a robot with a new runtime needs a new value in `CodegenRuntimeSchema` and its branches in `packages/core_ast/src/visitors/codegens/{python,cpp,java,aseba}_visitor.ts`.
4. **Hardware catalogue**: List the robot's connectors with their capabilities and the configurable component types with their slots (see "Hardware Catalogues & Connections" in `docs/architecture.md`), using the builders in `packages/platforms/src/hardware.ts`. Every preset must validate without errors. A new platform has no legacy configurations to import, so it needs no `legacyBlockTypes`, `legacyKeys`, or `legacyIds`.
5. **Verify**: Run `pnpm run validate:svg && pnpm run typecheck && pnpm run test`.

## B. Adding / Modifying Simulation Support or Custom Preset Chassis SVGs

1. **SVG Contract**: Add or update element IDs in `packages/platforms/src/svg_ids.ts`.
2. **SVG Asset**: Add or edit the SVG in `packages/platforms/assets/robot_chassis/`, ensuring every required `id="..."` attribute is present and its real size is set in cm, and reference it from the manifest's (or a `PresetConfiguration`'s) `chassis`.
3. **Validate**: Run `pnpm run generate:svg`, `pnpm run validate:svg`, and `pnpm --filter @edulab/simulator run test`.

## C. Adding / Modifying a Block, Sensor, or Actuator

1. **AST**: Add or extend the variant in `NepoExpr` or `NepoStmt` (`packages/core_ast/src/ast/nodes.ts`).
2. **Parser & Visitors**: Handle the block in `blockly_json_to_ast.ts`, `validator_visitor.ts`, `stack_machine_visitor.ts`, and target language visitors (`python_visitor.ts`, `cpp_visitor.ts`, `java_visitor.ts`, `aseba_visitor.ts`). A generator that cannot translate the node yet must list its kind in its `*_UNSUPPORTED_KINDS` (typecheck enforces one or the other); the validator then reports the block as an error instead of generating no code. Blocks that only some robots support are checked against the robot's `codegen` profile by `pythonSupports` (`codegens/python_robots.ts`), `cppSupports` (`codegens/cpp_visitor.ts`), `javaSupports` (`codegens/java_visitor.ts`), and `asebaSupports` (`codegens/aseba_visitor.ts`).
3. **Toolbox & UI**: Add the block definition in `apps/web/src/blockly/nepo_blocks.ts` and its `BlockPlacement` (with `tier`, `category`, optional `subcategory`, and `availabilityRule`) in `packages/platforms/src/common_blocks.ts`.
4. **Configurable component**: For a new sensor or actuator that users configure, add its type, and any new capability or connection key, to the enums in `packages/protocol/src/manifest.ts`. Add its `ComponentTypeDef` to the `hardware` of each robot that supports it, with the capabilities its slots require, and add `COMPONENT_<type>` and any new `CONNECTION_<slot>` texts to `packages/i18n/src/locales/`.
