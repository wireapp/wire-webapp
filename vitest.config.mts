import {resolve} from 'node:path';

import {defineConfig} from 'vitest/config';

const repositoryRoot = import.meta.dirname;
const webappSource = 'apps/webapp/src/script';
const serverCoverage = 'apps/server/{*,configuration/**/*,routes/**/*,util/**/*}.{js,ts}';

export default defineConfig({
  root: repositoryRoot,
  cacheDir: resolve(repositoryRoot, 'target/vitest/cache'),
  oxc: {decorator: {legacy: true, emitDecoratorMetadata: false}},
  test: {
    globals: false,
    maxWorkers: 2,
    pool: 'forks',
    // Projects shared with Jest opt into globals until their cutover.
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          globals: true,
          include: ['tools/**/*.test.{ts,mts}', 'apps/server/**/*.{test,spec}.{js,jsx,ts,tsx,mts,cts,mjs,cjs}'],
          exclude: ['**/dist/**', '**/build/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'commons-lib',
          environment: 'jsdom',
          globals: true,
          include: [
            `${webappSource}/commons/**/__tests__/**/*.{js,jsx,ts,tsx,mts,cts,mjs,cjs}`,
            `${webappSource}/commons/**/*.{spec,test}.{js,jsx,ts,tsx,mts,cts,mjs,cjs}`,
          ],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      autoAttachSubprocess: true,
      reportOnFailure: true,
      reportsDirectory: resolve(repositoryRoot, 'target/coverage'),
      reporter: ['html', 'lcovonly', 'text-summary'],
      include: [
        serverCoverage,
        'apps/server/http/**/*.{js,ts}',
        'apps/{webapp,server}/bin/**/*.{mts,ts,mjs}',
        `${webappSource}/**/*.{js,jsx,ts,tsx}`,
        'apps/webapp/src/page/**/*.js',
        'tools/**/*.{js,mjs,cjs,ts,mts,cts}',
        '{eslint,prettier,dependency-cruiser}.config.mjs',
        'i18next-scanner.config.cjs',
        'apps/{webapp,server}/rspack.config*.mts',
        'apps/webapp/{postcss.config,.copyconfigrc}.mjs',
      ],
      exclude: [
        '**/*.d.ts',
        '**/*.{test,spec,mock,mocks}.{js,jsx,ts,tsx,mts,cts,mjs,cjs}',
        '**/{__tests__,__mocks__,test,testSupport,fixtures}/**',
        '**/jest.config.*',
        '**/vitest.config.*',
        'tools/testReporting/**',
        '**/testUtils.ts',
        `${webappSource}/components/icon.tsx`,
      ],
      thresholds: {
        [serverCoverage]: {branches: 20, functions: 13, lines: 18, statements: 18},
        [`${webappSource}/core/**/*.{js,jsx,ts,tsx}`]: {branches: 49, functions: 53, lines: 62, statements: 62},
        [`${webappSource}/apiClient/**/*.{js,jsx,ts,tsx}`]: {branches: 50, functions: 40, lines: 53, statements: 53},
        [`${webappSource}/{*.{ts,tsx},!(core|apiClient|commons|uiKit)/**/*.{ts,tsx}}`]: {
          branches: 39,
          functions: 43,
          lines: 48,
          statements: 48,
        },
      },
    },
  },
});
