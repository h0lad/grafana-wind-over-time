import { defineConfig } from 'eslint/config';
import tsParser from '@typescript-eslint/parser';
import grafanaConfig from '@grafana/eslint-config';

export default defineConfig([
  {
    ignores: [
      '**/node_modules/',
      'dist/',
      'coverage/',
      'reports/',
      'test-results/',
      'test-results-*/',
      'playwright-report/',
      'blob-report/',
      'playwright/',
      '.codex/',
      '.agents/',
      '.aws/',
      '**/*.log',
      '**/.eslintcache',
    ],
  },
  ...grafanaConfig,
  { rules: { 'react/prop-types': 'off' } },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { parserOptions: { project: './tsconfig.json' } },
    rules: { '@typescript-eslint/no-deprecated': 'warn' },
  },
  { files: ['tests/**/*.{ts,tsx}'], rules: { 'react-hooks/rules-of-hooks': 'off' } },
  {
    files: ['**/*.{js,mjs,ts,tsx}'],
    languageOptions: { parser: tsParser },
    plugins: {
      source: {
        rules: {
          'no-comments': {
            meta: { type: 'suggestion', schema: [], messages: { forbidden: 'Source comments are not allowed.' } },
            create: (context) => ({
              Program: () => {
                for (const comment of context.sourceCode.getAllComments()) {
                  context.report({ loc: comment.loc, messageId: 'forbidden' });
                }
              },
            }),
          },
        },
      },
    },
    rules: { 'source/no-comments': 'error' },
  },
  {
    files: ['.config/types/**/*.d.ts'],
    rules: { 'no-duplicate-imports': 'off' },
  },
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
    },
  },
]);
