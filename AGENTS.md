# EDU Lab — Agent Guide

EDU Lab (repository `edu-lab`) is a reimplementation of the Open Roberta Lab: a pnpm Workspaces +
Turborepo TypeScript monorepo (Node 22) with a React 19 + Blockly v11+ web IDE, an isomorphic
AST/codegen core, a 2D simulator, browser drivers for robots, and a Fastify/Drizzle API.

## Layout

- `apps/web`: React 19 + Blockly + Zustand frontend (Vite)
- `apps/api`: Fastify 5 server, Drizzle ORM (PostgreSQL 16 / PGlite), legacy database migrator
- `apps/compiler_workers`: cross-compiler orchestrator
- `packages/protocol`: Zod schemas (manifests, block placements, presets, opcodes); no internal deps
- `packages/core_ast`: Blockly JSON / legacy XML → AST → validation, codegen (Python, C++, Java, Aseba), bytecode
- `packages/platforms`: robot manifests (`src/manifests/<family>.ts`), presets, SVG assets and their ID contracts
- `packages/simulator`: stack machine VM and 2D simulation scene
- `packages/hardware_web`: WebUSB, WebSerial, WebBluetooth and WebAudio drivers
- `packages/i18n`: translations; `packages/extensions_pxt`: MakeCode extension loader
- `config/platforms.json`: per-deployment platform visibility (`visible`, `hidden`, `disabled`),
  read by the API and served to the web app; see docs/architecture.md

`protocol`, `i18n`, `core_ast`, `platforms` and `extensions_pxt` run unchanged in the browser, the API and the CLI.

## Commands (from the repository root)

- `pnpm install`, `pnpm run build`
- `pnpm run dev`: web UI on `http://localhost:1999` (proxies `/api` and `/rest` to the API on `:3000`)
- Browser testing: sandboxed agents can't reach a server they start themselves, so the user runs
  `pnpm run dev` in their own terminal; check `http://localhost:1999` is up before starting another.
- `pnpm run typecheck`, `pnpm run lint` (`lint:fix`), `pnpm run format` (`format:check`)
- `pnpm run test` (one package: `pnpm --filter @edulab/core-ast run test`)
- `pnpm run validate:svg`: after editing `svg_ids.ts` or any `.svg` asset
- `pnpm run generate:svg`: after editing a chassis `.svg` or adding one to a manifest
- `pnpm run db:generate`: after editing `apps/api/src/db/schema.ts`
- `pnpm run migrate:legacy /path/to/openroberta-db.script`

Before finishing a change, run `typecheck`, `lint`, `format:check` and `test`. There are no git hooks.

## Rules

1. **Never delete blocks** when a configuration change makes them unavailable. Keep them in the AST
   and emit a `ValidationDiagnostic` with the offending `blockId`.
2. **`BlockPlacement.subcategory`** is a single optional string, never nested.
3. **Code style**: Google TypeScript Style Guide (ESLint + Prettier: single quotes, trailing commas,
   100 columns; `strict`, `noImplicitOverride`, `noFallthroughCasesInSwitch`). Named exports only;
   `import type` for type-only imports; no `any`, tests included (narrow `unknown`); interfaces over
   object type aliases, no `I` prefix; no `public`; annotate object literals instead of asserting;
   `Number()` instead of `parseInt` (except a non-decimal radix); Node built-ins as namespace imports;
   prefer narrowing over `!`. Exceptions: `*.config.ts` default-export; Zod schemas are
   `FooSchema` + `type Foo`; library overrides keep their names; JSX attributes use double quotes;
   `_` marks an unused parameter.
4. **Blockly `this` callbacks** (`init`, extensions, mutator methods, dropdown generators) stay
   `function (this: …)` expressions, never arrow functions. Blockly APIs typed `any` go through
   `apps/web/src/blockly/blockly_typing.ts`.
5. **Zustand**: never call `useLabStore()` without a selector; one atomic selector per value;
   `useShallow` for objects/arrays; `useLabStore.getState()` in handlers, effects and non-React code.
6. **Styling**: plain global CSS with the `edu-` prefix. Shared rules go in
   `apps/web/src/styles/primitives.css`, others in a `<component>.css` next to the `.tsx`. Use
   `var(--edu-*)` tokens, no hex colors. No `style={{…}}` for static styling; for runtime values set
   an `--edu-*` custom property.
7. **Self-host everything**: never load fonts, icons, images, sounds, stylesheets or scripts from
   another origin. Record each copied asset (and ported legacy-lab material) in
   `THIRD_PARTY_NOTICES.md`.
8. **File names** are snake_case (`sim_scene.ts`, `core_ast.test.ts`); tool configs and npm package
   names keep their required forms.
9. **Comments and docstrings**: brief, single-line where possible.
   - Docstrings say what a function does or returns, not how. Add `@param` only for parameters
     whose name doesn't explain them.
   - Inline comments only for non-obvious code. The logic (steps, fallbacks, defaults, special
     cases) is explained here, next to the code that implements it, not in the docstring.
   - Don't name the legacy lab as the origin of values or behavior, since most of EDU Lab
     inherits from it. Name it only where the origin explains code that would look wrong otherwise.
10. **Product name** is EDU Lab: no Open Roberta names or logos in the UI or new assets (naming it as
    the origin of ported material is fine).
11. **Closed value sets are typed**: IDs, codes, keys, types and kinds with a set of values fixed at
    compile time are a Zod enum (`FooSchema` + `type Foo`) or a string literal union, never `string`,
    so typos don't compile. Use `string` only for open or external values (legacy XML, user input,
    keys built at runtime), with a comment saying why.

## More documentation

- [docs/architecture.md](docs/architecture.md): full file tree; manifests and toolbox filtering; URL
  parameters and languages; AST, validation and codegen; simulation (chassis SVGs, sensors, robot
  view); hardware transports; MakeCode loader; database and password migration
- [docs/robot_platforms.md](docs/robot_platforms.md): all 31 platforms with languages, compilers,
  simulation and transports
- [docs/playbooks.md](docs/playbooks.md): adding a robot platform, simulation support or a chassis
  SVG, a block, sensor or actuator
- [docs/conventions.md](docs/conventions.md): styling layers, full code style, third-party assets
  and licenses

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.

<!-- END:turborepo-agent-rules -->
