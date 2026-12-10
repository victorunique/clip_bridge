/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  packageManager: 'npm',
  testRunner: 'vitest',
  vitest: {
    configFile: 'vitest.config.ts',
  },
  mutate: [
    'shared/src/**/*.ts',
    'worker/src/services/crypto.ts',
    'worker/src/services/cursor.ts',
    'worker/src/services/code.ts',
    'worker/src/services/range.ts',
    'worker/src/services/imageInspection.ts',
    '!**/index.ts',
  ],
  reporters: ['clear-text', 'progress', 'json'],
  coverageAnalysis: 'perTest',
  thresholds: {
    high: 90,
    low: 85,
    break: 85,
  },
};
