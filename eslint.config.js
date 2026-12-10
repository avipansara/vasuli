// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // Everything else in the repo is linted: npm run lint runs `expo lint .`.
    ignores: ['dist/*', 'ios/**', 'android/**', 'marketing/**', '.agents/**', '.claude/**', '.opencode/**', '.expo/**'],
  },
  {
    rules: {
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
  {
    // Shipped code logs only actionable output: console.warn for deprecations,
    // console.error for errors. CLI scripts under scripts/ may print freely.
    files: ['{app,components,constants,contexts,hooks,lib,services,utils,supabase/functions}/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    // Node CommonJS CLI scripts.
    files: ['scripts/**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { __dirname: 'readonly', __filename: 'readonly', require: 'readonly', module: 'writable', process: 'readonly' },
    },
  },
  {
    // Deno URL/npm:/jsr: imports; npm run typecheck:supabase resolves them.
    files: ['supabase/functions/**/*.ts'],
    rules: { 'import/no-unresolved': 'off' },
  },
]);
