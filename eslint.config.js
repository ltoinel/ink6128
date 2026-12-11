import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * The machine (src/z80, src/cpc, src/disk, src/tape, src/basic) runs both in the page and in Node:
 * it may use the language's own globals, but none of the browser's or Node's.
 */
const ALLOWED_IN_CORE = new Set([...Object.keys(globals.es2022), 'TextEncoder', 'TextDecoder', 'console']);
const PLATFORM_GLOBALS = [...new Set([...Object.keys(globals.browser), ...Object.keys(globals.node)])]
  .filter((name) => !ALLOWED_IN_CORE.has(name))
  .map((name) => ({
    name,
    message:
      'The emulator core runs in the browser and in Node: keep platform code in src/ui or src/main.ts.',
  }));

export default tseslint.config(
  // .claude holds Claude Code's worktrees: whole copies of the repository, linted in their own.
  { ignores: ['dist', 'coverage', 'node_modules', '.claude'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      eqeqeq: 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
      complexity: ['error', 20],
      'max-lines-per-function': ['error', { max: 80, skipBlankLines: true, skipComments: true }],
      '@typescript-eslint/explicit-function-return-type': ['error', { allowExpressions: true }],
      '@typescript-eslint/consistent-type-imports': 'error',
      // Emulation code is bit arithmetic on numbers: these two rules only add noise.
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/prefer-literal-enum-member': 'off',
    },
  },
  {
    files: ['src/z80/**', 'src/cpc/**', 'src/disk/**', 'src/tape/**', 'src/basic/**'],
    rules: {
      'no-restricted-globals': ['error', ...PLATFORM_GLOBALS],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '^node:', message: 'The emulator core must not depend on Node.' },
            {
              regex: '(^|/)(ui|i18n)(/|$)|(^|/)(main|audio|input|joystick)$',
              message: 'The emulator core must not depend on the page.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['tests/**', 'scripts/**'],
    rules: {
      'no-console': 'off',
      'max-lines-per-function': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-empty-function': 'off',
    },
  },
  {
    // The discs' build scripts: asset generators draw pixel by pixel.
    files: ['disks/**'],
    rules: {
      'no-console': 'off',
      complexity: 'off',
      'max-lines-per-function': 'off',
      '@typescript-eslint/no-misused-spread': 'off',
    },
  },
  { files: ['**/*.js', '**/*.mjs'], ...tseslint.configs.disableTypeChecked },
  {
    files: ['scripts/**/*.mjs'],
    rules: { 'no-console': 'off', '@typescript-eslint/explicit-function-return-type': 'off' },
  },
  prettier,
);
