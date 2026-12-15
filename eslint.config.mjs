// ESLint flat config enforcing the Google TypeScript Style Guide
// (https://google.github.io/styleguide/tsguide.html) plus the project exceptions documented in
// docs/conventions.md. Formatting is owned by Prettier (.prettierrc.json); eslint-config-prettier
// turns off every stylistic rule that would conflict with it.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import importX from 'eslint-plugin-import-x';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.turbo/**',
      'apps/compiler_workers/.cache/**',
      'apps/api/drizzle/**',
      '**/*.generated.ts',
      'packages/i18n/src/locales/generated/**',
    ],
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { 'import-x': importX },
    rules: {
      // --- Google TS style guide: language features ---
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-var': 'error',
      'prefer-const': 'error',
      radix: 'error',
      'no-new-wrappers': 'error',
      'no-throw-literal': 'off',
      '@typescript-eslint/only-throw-error': 'error',
      // Function expressions are only allowed when they must rebind `this` (Blockly block
      // `init`, extensions, dropdown generators). Never convert those to arrow functions.
      'prefer-arrow-callback': ['error', { allowUnboundThis: true }],
      'import-x/no-default-export': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'TSEnumDeclaration[const=true]',
          message: 'Style guide: do not use const enum.',
        },
        {
          selector: 'ExportNamedDeclaration > VariableDeclaration[kind="let"]',
          message: 'Style guide: no mutable exports.',
        },
        {
          selector: "CallExpression[callee.name='parseFloat']",
          message: 'Style guide: use Number() to parse decimal numbers.',
        },
      ],

      // --- Google TS style guide: type system ---
      '@typescript-eslint/explicit-member-accessibility': ['error', { accessibility: 'no-public' }],
      '@typescript-eslint/array-type': ['error', { default: 'array-simple' }],
      '@typescript-eslint/consistent-type-definitions': ['error', 'interface'],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { fixStyle: 'separate-type-imports' },
      ],
      '@typescript-eslint/consistent-type-exports': 'error',
      '@typescript-eslint/consistent-type-assertions': [
        'error',
        { assertionStyle: 'as', objectLiteralTypeAssertions: 'allow-as-parameter' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-namespace': 'error',
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      '@typescript-eslint/no-non-null-assertion': 'warn',
      '@typescript-eslint/ban-ts-comment': 'error',
      '@typescript-eslint/prefer-optional-chain': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],

      // --- Covered elsewhere or conflicting with library idioms ---
      // tsc's noFallthroughCasesInSwitch understands exhaustive inner switches; this rule does not.
      'no-fallthrough': 'off',
      // Fastify route handlers are `async` functions that return the reply payload.
      '@typescript-eslint/require-await': 'off',

      // --- Google TS style guide: naming ---
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'default', format: ['camelCase'], leadingUnderscore: 'allow' },
        // CONSTANT_CASE for module-level constants; PascalCase for TSX components and, as a
        // documented project exception, Zod schemas (`FooSchema` + `type Foo = z.infer<…>`).
        {
          selector: 'variable',
          modifiers: ['const'],
          format: ['camelCase', 'UPPER_CASE', 'PascalCase'],
          leadingUnderscore: 'allow',
        },
        { selector: 'function', format: ['camelCase', 'PascalCase'] },
        { selector: 'typeLike', format: ['PascalCase'] },
        {
          selector: 'interface',
          format: ['PascalCase'],
          custom: { regex: '^I[A-Z]', match: false },
        },
        { selector: 'enumMember', format: ['PascalCase', 'UPPER_CASE'] },
        {
          selector: 'classProperty',
          modifiers: ['static', 'readonly'],
          format: ['camelCase', 'UPPER_CASE'],
        },
        // Property names often mirror external data: Blockly JSON (`message0`, `NUM`), legacy
        // XML, Drizzle columns, HTTP headers, opcodes. They are not checked.
        {
          selector: ['objectLiteralProperty', 'typeProperty', 'objectLiteralMethod', 'typeMethod'],
          format: null,
        },
        { selector: 'import', format: null },
        // Overrides must keep the library's name, e.g. Blockly's `doClassValidation_`.
        { selector: ['classMethod', 'classProperty'], modifiers: ['override'], format: null },
      ],
    },
  },
  {
    // Blockly types `Abstract.type` as `string` but its event-type constants as a string enum, so
    // `e.type === Blockly.Events.BLOCK_CHANGE` is a correct comparison the rule rejects.
    files: ['apps/web/src/blockly/**/*.{ts,tsx}'],
    rules: { '@typescript-eslint/no-unsafe-enum-comparison': 'off' },
  },
  {
    files: ['**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    // Vite and drizzle-kit load the config file's default export. These files are outside the
    // package tsconfigs, so they are linted without type information.
    files: ['**/*.config.ts'],
    extends: [tseslint.configs.disableTypeChecked],
    rules: {
      'import-x/no-default-export': 'off',
      '@typescript-eslint/consistent-type-exports': 'off',
    },
  },
  {
    // Modules that only the config files import, likewise outside the package tsconfigs.
    files: ['apps/web/licenses_text.ts'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    files: ['**/__tests__/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-expect-error': 'allow-with-description' },
      ],
    },
  },
  prettier,
);
