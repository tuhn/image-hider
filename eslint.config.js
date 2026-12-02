import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: ['node_modules/', 'dist/', 'test-results/', 'playwright-report/'],
  },
  js.configs.recommended,
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-implicit-globals': 'error',
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
      'no-var': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
    },
  },
  // Service worker and SW-only lib files: ES modules.
  {
    files: ['extension/background.js', 'extension/lib/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.serviceworker, ...globals.webextensions },
    },
  },
  // Content scripts, the content-side lib files and the options page: classic scripts (SPEC 4, CLAUDE.md layout).
  {
    files: [
      'extension/content/**/*.js',
      'extension/options/**/*.js',
      'extension/lib/media-hosts.js',
      'extension/lib/css-image.js',
      'extension/lib/size-threshold.js',
    ],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser, ...globals.webextensions },
    },
  },
  // Dev tooling and tests: Node ESM.
  {
    files: ['scripts/**/*.mjs', 'tests/**/*.js', '*.config.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  // Code passed to page.evaluate / serviceWorker.evaluate runs in the browser.
  {
    files: ['tests/e2e/**/*.js', 'scripts/store-images.mjs'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.webextensions },
    },
  },
];
