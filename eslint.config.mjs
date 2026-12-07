// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**'] },

  js.configs.recommended,

  // Type-aware rules: ESLint asks the TypeScript compiler about types, so it can
  // catch bugs plain syntax rules can't (e.g. a Promise nobody awaited).
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // The #1 bug in async socket handlers: an un-awaited promise whose error vanishes.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },

  // Plain JS config files aren't part of any tsconfig: lint them without type info.
  { files: ['**/*.{js,mjs,cjs}'], extends: [tseslint.configs.disableTypeChecked] },

  {
    files: ['apps/server/**/*.ts', 'packages/**/*.ts', '**/*.config.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['apps/server/**/*.ts'],
    rules: {
      // Nest modules are often empty decorated classes by design.
      '@typescript-eslint/no-extraneous-class': 'off',
    },
  },
  {
    // The game logic must stay a pure state machine: no framework, no I/O,
    // no hidden clock or randomness. Time and ids come in through events/ctx.
    files: ['apps/server/src/game/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@nestjs/*', 'ioredis', 'socket.io', 'node:*'],
              message: 'game/ must stay pure: no I/O or framework code.',
            },
            { group: ['../*'], message: 'game/ must not depend on the rest of the server.' },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'Pass time in via ctx.now.' },
        { object: 'Math', property: 'random', message: 'Inject randomness (see RandomInt).' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Pass time in via ctx.now.',
        },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },

  // Must be last: turns off stylistic rules that would fight Prettier.
  prettier,
);
