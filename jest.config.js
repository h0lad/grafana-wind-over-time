process.env.TZ = 'UTC';

const esm = [
  '.pnpm',
  '@grafana/schema',
  '@react-hookz/web',
  '@ver0/deep-equal',
  '@wojtekmaj/date-utils',
  'd3',
  'd3-color',
  'd3-force',
  'd3-interpolate',
  'd3-scale-chromatic',
  'get-user-locale',
  'marked',
  'memoize',
  'mimic-function',
  'ol',
  'react-calendar',
  'react-colorful',
  'rxjs',
  'uuid',
];

module.exports = {
  testMatch: ['<rootDir>/tests/unit/**/*.test.{ts,tsx}'],
  testEnvironment: 'jest-environment-jsdom',
  setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
  transform: {
    '^.+\\.(t|j|mj)sx?$': [
      '@swc/jest',
      { sourceMaps: 'inline', jsc: { parser: { syntax: 'typescript', tsx: true, dynamicImport: true } } },
    ],
  },
  transformIgnorePatterns: [`node_modules\\/(?!.*(${esm.join('|')})\\/.*)`],
  collectCoverageFrom: ['src/model/**/*.ts', 'src/components/geometry.ts'],
  coverageThreshold: { global: { statements: 90, branches: 85, functions: 90, lines: 90 } },
};
