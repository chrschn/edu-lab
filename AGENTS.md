# EDU Lab — Agent Guide

EDU Lab (repository `edu-lab`) is a reimplementation of the Open Roberta Lab: a pnpm Workspaces +
Turborepo TypeScript monorepo (Node 22) with a React 19 + Blockly v11+ web IDE, an isomorphic
AST/codegen core, a 2D simulator, browser drivers for robots, and a Fastify/Drizzle API.

## Layout

- `apps/web`: React 19 + Blockly + Zustand frontend (Vite)
- `apps/api`: Fastify 5 server, Drizzle ORM (PostgreSQL / PGlite), legacy database migrator
- `apps/compiler_workers`: cross-compiler orchestrator
- `packages/protocol`: Zod schemas (manifests, block placements, presets, opcodes); no internal deps
- `packages/core_ast`: Blockly JSON / legacy XML → AST → validation, codegen (Python, C++), bytecode
- `packages/blocks`: Blockly-free block definitions (Blockly JSON), shared by the web app and the API
- `packages/platforms`: robot manifests (`src/manifests/<family>.ts`), presets, SVG assets and their ID contracts
- `packages/simulator`: stack machine VM and 2D simulation scene
- `packages/hardware_web`: WebUSB, WebHID, WebSerial, WebBluetooth and WebAudio drivers
- `packages/i18n`: translations; `packages/extensions_pxt`: MakeCode extension loader
- `config/platforms.json`: per-deployment platform visibility (`visible`, `hidden`, `disabled`),
  read by the API and served to the web app; see docs/architecture.md
- `config/chat.json`: the AI chat buddy (on/off, model endpoint, rate limits, token budgets)

`protocol`, `i18n`, `blocks`, `core_ast`, `platforms` and `extensions_pxt` run unchanged in the browser, the API and the CLI.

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

Before finishing a change, run `typecheck`, `lint`, `format:check` and `test`. There are no commit hooks.

## Version control

Use Jujutsu (`jj`) for version control (the `jj` skill); fall back to `git` only if `jj` fails with
"command not found" or "there is no jj repo".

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
12. **The chat buddy knows the lab's UI**: a change to a visible element of the lab (top bar, tabs,
    program menu, drawers, toolbox, run buttons) or to the account page's sections updates what the
    chat tells the model about it. The scope and the files are in docs/architecture.md, "AI Chat
    Buddy".
13. **Security**: read [docs/security_guidelines.md](docs/security_guidelines.md) before adding or
    changing Zod schemas, parsers, AST/codegen visitors, API routes, auth/sessions, database
    queries, in-memory state/throttles, subprocesses/compilers, or file imports/exports.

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
- [docs/user_accounts.md](docs/user_accounts.md): accounts, sessions, groups with class codes and
  picture passwords, templates, cloud programs with autosave and versions, the content store, rate
  limits, routes and deployment settings
- [docs/neural_networks.md](docs/neural_networks.md): the xNN extension: network model and storage,
  legacy import, engine, simulation and codegen, blocks and validation, the xNN tab, platforms
- [docs/security_guidelines.md](docs/security_guidelines.md): defensive rules against unbounded
  inputs, AST/codegen/header/CSV injection, fail-open defaults, unbounded server state, ReDoS and
  stack overflows, prototype keys, TOCTOU races, auth/proxy pitfalls, and compiler isolation

## Turborepo

Before changing Turborepo config or commands, read the docs bundled with the installed `turbo`
(`node_modules/turbo/docs/`); they may differ from your training data.
