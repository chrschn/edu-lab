# Conventions

Styling, code style, and third-party assets in full. [AGENTS.md](../AGENTS.md) has the short version.

## Web UI Styling (`apps/web`)

Plain global CSS with an `edu-` class-name prefix (no CSS Modules, no CSS-in-JS), in two layers:

1. **Global layer (`apps/web/src/styles/`)**, imported once in `main.tsx` **before** `App`, so that component stylesheets come later in the cascade and can override it:
   - `tokens.css`: CSS custom properties (`--edu-teal`, `--edu-muted`, `--edu-border`, `--edu-surface-*`, `--edu-danger`). Blockly category colors (`--edu-block-<category>`, e.g. `--edu-block-nn`) are set on `:root` at startup from `apps/web/src/blockly/category_colours.ts` (the colours themselves are in `packages/blocks/src/category_colours.ts`).
   - `base.css`: reset and `html`/`body`/`#root` defaults.
   - `primitives.css`: shared building blocks used by more than one component: `.edu-card`, `.edu-card-title`, `.edu-section-title`, `.edu-help-text`, `.edu-meta-text`, `.edu-badge`, `.edu-field` + `.edu-input`, `.edu-tier-btn`, `.edu-btn-danger`, `.edu-icon-btn`, `.edu-table`, `.edu-row`.
2. **Component layer**: a co-located `<component>.css` (e.g. `configuration/configuration_tab.css`) imported at the top of `<component>.tsx`, holding rules used only by that component, with names prefixed by the component's area (`.edu-config-*`, `.edu-sim-*`, `.edu-drawer-*`, `.edu-modal-*`).

- State variants are modifier classes chained onto the base class (`.active`, `.selected`, `.primary`, `.saved`, `.nn-active`), toggled via `className={`edu-x ${cond ? 'selected' : ''}`}`.
- CSS custom properties set from `style` props must be named `--edu-*`; `apps/web/src/css_vars.d.ts` types them on React's `CSSProperties`, so no cast is needed.

## Code Style (Google TypeScript Style Guide)

All TypeScript follows the [Google TypeScript Style Guide](https://google.github.io/styleguide/tsguide.html), enforced by `eslint.config.mjs` (ESLint 9 + type-aware typescript-eslint) and laid out by Prettier (`.prettierrc.json`: single quotes, trailing commas, 100 columns). There are no git hooks: run `pnpm run format` and `pnpm run lint` before committing.

- **Key rules**: named exports only; `import type` for type-only imports; no `any` (narrow `unknown` instead), including tests; interfaces over object type aliases, without `I` prefix; no `public` modifier; annotate object literals (`const x: T = {…}`) instead of asserting them; `parseInt` only with a non-decimal radix on validated input, `Number()` otherwise; Node built-ins as namespace imports (`import * as fs from 'node:fs'`).
- **Project exceptions**:
  1. `*.config.ts` files default-export (required by Vite and drizzle-kit).
  2. Blockly callbacks that receive the block as `this` (`init`, extensions, mutator methods, dropdown generators) stay `function (this: Blockly.Block) {…}` expressions; never convert them to arrow functions.
  3. Zod schemas use PascalCase names (`FooSchema` + `type Foo = z.infer<typeof FooSchema>`).
  4. Methods overriding a library method keep its name (Blockly's `doClassValidation_`).
  5. JSX attributes use double quotes; a leading `_` marks an unused parameter.
- **Library typing gaps**: Blockly APIs typed `any` (field values, block definitions, serialized workspaces, toolbox categories) are accessed through `apps/web/src/blockly/blockly_typing.ts`. Put any new assertion for such a gap there, with a comment saying why.
- Remaining non-null assertions (`!`) are lint warnings; prefer narrowing in new code.

## Third-Party Assets: Self-Hosted, with Origin and License

The web app loads **nothing from other origins at runtime**: no fonts, icons, images, sounds, stylesheets, or scripts from Google Fonts, icon libraries, or CDNs. Every such asset is inlined or self-hosted:

- **Copy, don't link**: inline small assets into the code (SVG icon paths in `apps/web/src/icons/icons.ts`) or copy the files into the repository and serve them from the lab's own origin: bundled assets under `apps/web/src/assets/` (e.g. `fonts/` with `fonts.css`, imported in `main.tsx`), and files Blockly or the browser load by fixed URL under `apps/web/public/` (e.g. `blockly/media/`). npm packages are fine, as their code is bundled.
- **Record origin and license**: add every copied third-party asset to `THIRD_PARTY_NOTICES.md` (author/copyright, source URL, license, where it is used, and any changes), and keep its license text next to it where the license requires it (e.g. the `OFL-*.txt` files beside the fonts). Copy assets unchanged where possible. Only use licenses compatible with the lab's Apache License 2.0 (e.g. Apache-2.0, MIT, BSD, ISC, SIL OFL 1.1 for fonts).
- **Material from the legacy lab**: list assets, texts, and code ported from the legacy Open Roberta Lab (https://github.com/OpenRoberta/openroberta-lab) or its Blockly fork (https://github.com/OpenRoberta/blockly) in the "Open Roberta Lab" section of `THIRD_PARTY_NOTICES.md`, with where it is used and how it was changed. Keep its `NOTICE` text in `NOTICE` unchanged.
- **Keep the notices of ported code**: a file that ports code under a license that asks for its notices (Apache-2.0 §4(c), MIT, BSD) starts with a comment that names the source, its copyright and license, and that EDU Lab changed it (e.g. `pybricks_cobs.ts`, the neural network files from the TensorFlow Playground).
- **Platform photos**: `packages/platforms/assets/platform_photos/` holds photos only of the platforms that `config/platforms.json` shows, as `platforms.test.ts` checks; the platform card shows a grey placeholder for the others. A new photo is one taken by the project or with a license that allows it, recorded in `THIRD_PARTY_NOTICES.md` like any other asset.
- **Keep own and copied assets apart**: `icons.ts` holds Material Symbols (Apache-2.0, unchanged paths) in `MATERIAL_ICONS` and icons drawn for the lab in `LAB_ICONS`; a new icon goes into the section it comes from.
- **Ship the licenses**: the web build generates `licenses.txt` next to `index.html` (`rollup-plugin-license` in `apps/web/vite.config.ts`, its text from `apps/web/licenses_text.ts`). It lists the bundled npm packages automatically and includes `THIRD_PARTY_NOTICES.md`; license texts of copied assets that the build bundles (like the font licenses) must be added to `licensesText` there, and those of npm packages that ship them only in comments, which minification strips, to `KNOWN_LICENSE_TEXTS`.
- **Enforced**: `apps/web/src/__tests__/self_hosted_assets.test.ts` fails if `index.html` or any stylesheet references another origin.
