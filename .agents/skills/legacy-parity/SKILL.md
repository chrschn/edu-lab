---
name: legacy-parity
description: >-
  Compare and port features, UI styles, Blockly blocks, AST visitors, code generators, 2D
  simulation, hardware protocols and REST endpoints from the legacy Open Roberta Lab
  (`../openroberta-lab`) and its sibling repositories into `edu-lab`. Use whenever the user asks to
  compare a feature with the old lab, check how the legacy lab implemented something, or make
  `edu-lab` match legacy behavior.
---

# Legacy Parity

Reference repositories live next to `edu-lab` in `../`. Locally: `openroberta-lab` (Java 11 Maven
backend, `OpenRobertaWeb` TypeScript frontend, one `Robot*` module per family) and
`robertalab-ev3dev`. Clone others on demand with
`git clone --depth 1 https://github.com/OpenRoberta/<repo>.git ../<repo>`:

| Repository              | Inspect for                                                                       |
| :---------------------- | :-------------------------------------------------------------------------------- |
| `blockly`               | Legacy Blockly fork: block `init()`s (`blocks/*.js`), dropdowns, mutators, colors |
| `ora-cc-rsc`            | Cross-compiler flags, runtime headers, `.hex`/`.mpy` packaging                    |
| `arduino-resources`     | `avr-gcc`/ARM/ESP32 build scripts and bundled Arduino libraries                   |
| `openroberta-connector` | USB/serial flashing (`avr109`, `stk500v1`, `bossa`, `progbob`), token polling     |
| `app-android`           | WeDo 2.0 BLE GATT UUIDs and payloads                                              |
| `robertalab-ev3dev`     | The web connector running on the `ev3dev` hub, the last release was `v1.7.4`.     |

## Where to look

Legacy paths are relative to `../openroberta-lab`; `<M>` is a `Robot*` module.

| Topic                    | Legacy                                                                                                                                                  | `edu-lab`                                                                                      |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------- |
| UI layout, controllers   | `OpenRobertaServer/staticResources/index.html`, `OpenRobertaWeb/src/app/roberta/controller/`                                                            | `apps/web/src/app.tsx`, `components/`, `store/use_lab_store.ts`                                |
| Styles, fonts, icons     | `OpenRobertaServer/staticResources/app/scss/`, `staticResources/css/{fonts,img}/`                                                                       | `apps/web/src/styles/`, per-component `.css`, `icons/`                                         |
| Blocks                   | `blockly` repo; `staticResources/blockly/msg/js/<locale>.js`                                                                                            | `apps/web/src/blockly/nepo_blocks.ts`, `packages/i18n/src/locales/`                            |
| Toolboxes, configuration | `<M>/src/main/resources/<robot>.{program.toolbox.{beginner,expert},program.default,configuration.*}.xml`, `OpenRobertaWeb/src/app/configVisualization/` | `packages/platforms/src/manifests/<family>.ts`                                                 |
| AST, parsing             | `OpenRobertaRobot/src/main/resources/blockNames.properties`, `OpenRobertaRobot/.../syntax/**`                                                           | `packages/core_ast/src/{ast/nodes,parser/blockly_json_to_ast,migrator/legacy_xml_migrator}.ts` |
| Validation               | `<M>/.../visitor/validate/*ValidatorAndCollectorVisitor.java`                                                                                           | `packages/core_ast/src/visitors/validator_visitor.ts`                                          |
| Code generation          | `<M>/.../visitor/codegen/*Visitor.java`; golden files in `<M>/src/test/resources/`                                                                      | `packages/core_ast/src/visitors/codegens/`, `src/__tests__/`                                   |
| Stack machine            | `OpenRobertaRobot/.../AbstractStackMachineVisitor.java`, `OpenRobertaWeb/src/app/nepostackmachine/`                                                     | `core_ast/.../stack_machine_visitor.ts`, `protocol/src/opcodes.ts`, `simulator/src/vm/`        |
| Simulation               | `OpenRobertaWeb/src/app/simulation/simulationLogic/` (`simulation.scene.ts`, `robot.*.ts`)                                                              | `packages/simulator/src/engine/`, `apps/web/src/simulation/`, `platforms/src/svg_ids.ts`       |
| Hardware transports      | `OpenRobertaWeb/src/app/roberta/controller/connections/`, `openroberta-connector`                                                                       | `packages/hardware_web/src/`                                                                   |
| Compilers                | `<M>/.../worker/compile/*.java`, `ora-cc-rsc`, `arduino-resources`                                                                                      | `apps/compiler_workers/`                                                                       |
| REST, database           | `OpenRobertaServer/.../javaServer/restServices/**`, `.../persistence/**`                                                                                | `apps/api/src/{app.ts,db/schema.ts,services/,cli/}`                                            |

Robot properties: `<M>/src/main/resources/<robot>.properties` (line 1 may `#include` a base file).
Modules: `RobotArdu` (uno, nano, mega, nano33ble, mbot, botnroll, bob3, rob3rta, sensebox,
festobionic, festobionicflower), `RobotCyberpi` (mbot2), `RobotEdison`, `RobotEV3` (ev3lejosv1,
ev3dev, ev3c4ev3, xNN), `RobotFischertechnik` (txt4), `RobotMbed` (calliope*, microbit*, joycar),
`RobotNAO`, `RobotNXT`, `RobotRobotino`, `RobotSpike` (spike, spikePybricks, rcj), `RobotThymio`,
`RobotWeDo`.

## Workflow

1. Find the legacy source with grep and read only the relevant ranges; for codegen or parsing,
   read the golden files of the affected blocks only.
2. Read the `edu-lab` counterpart.
3. Close behavioral gaps (generated code, toolbox tiers and `subcategory`, colors and layout,
   sensor physics and units), but keep these intentional differences:
   - Blockly v11+ JSON definitions instead of the fork's custom mutations (match colors, fields,
     labels, connectors).
   - Blocks made unavailable by configuration stay and get a diagnostic (`AGENTS.md` rule 1).
   - Declarative SVG anchor IDs instead of hardcoded canvas coordinates.
   - Direct WebSerial/WebUSB instead of `openroberta-connector`.
   - EDU Lab branding and `--edu-*` tokens, not Open Roberta names, logos or hex colors.
4. Write ported code in `edu-lab` style, not legacy Java/JS idioms, add Vitest coverage, record
   ported material in `THIRD_PARTY_NOTICES.md`, and run the checks from `AGENTS.md`.

## Subagents

Answer from direct grep and ranged reads when the feature touches a few known files (the table
above). Start a `legacy-explorer` agent only for a question spanning many files or an unknown
location: at most one per question, never more than two in total, and only one running at a time.
Don't use `Explore` or `general-purpose` for this skill.
