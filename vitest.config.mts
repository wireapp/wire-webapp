/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

import {resolve} from 'node:path';

import {configDefaults, defineConfig} from 'vitest/config';

const repositoryRoot = import.meta.dirname;
const webappSource = 'apps/webapp/src/script';
const coreTestDirectory = 'apps/webapp/test/core';
const serverCoverage = 'apps/server/{*,configuration/**/*,routes/**/*,util/**/*}.{js,ts}';
const testFilePattern = '*.{test,spec}.{js,jsx,ts,tsx,mjs,cjs,mts,cts}';

const coreTests = `${webappSource}/core/**/${testFilePattern}`;
const platformIndependentTests = `${webappSource}/{apiClient,logger,outbox}/**/${testFilePattern}`;

export default defineConfig({
  root: repositoryRoot,
  cacheDir: resolve(repositoryRoot, 'target/vitest/cache'),
  oxc: {decorator: {legacy: true, emitDecoratorMetadata: false}},
  test: {
    globals: false,
    env: {TZ: 'UTC'},
    pool: 'forks',
    exclude: [
      ...configDefaults.exclude,
      '**/{__mocks__,build,dist,fixtures}/**',
      'apps/webapp/test/e2eTests/**',
      'apps/webapp/test/e2e_tests/**',
      'apps/webapp/test/manual/**',
    ],
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: [`{apps/server,apps/webapp/bin,tools}/**/${testFilePattern}`, platformIndependentTests],
        },
      },
      {
        test: {
          name: 'webapp',
          environment: 'jsdom',
          include: [`apps/webapp/{src,test}/**/${testFilePattern}`],
          exclude: [platformIndependentTests, coreTests],
        },
      },
      {
        test: {
          name: 'core-lib',
          environment: 'node',
          // Use the Core SDK fixture for tests with controlled Core Crypto dependencies.
          alias: [
            {
              find: /^@wireapp\/core-crypto$/,
              replacement: resolve(repositoryRoot, coreTestDirectory, '__mocks__/@wireapp/core-crypto.ts'),
            },
          ],
          setupFiles: [`${coreTestDirectory}/coreTestSetup.ts`],
          include: [coreTests],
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
        'apps/webapp/test/rspackSmoke/rspackSmokeAssetPathResolver.ts',
        'apps/webapp/test/rspackSmoke/rspackSmokeServerOptions.ts',
        'tools/**/*.{js,mjs,cjs,ts,mts,cts}',
        '{eslint,prettier,dependency-cruiser}.config.mjs',
        'i18next-scanner.config.cjs',
        'apps/{webapp,server}/rspack.config*.mts',
        'apps/webapp/{postcss.config,.copyconfigrc}.mjs',
      ],
      exclude: [
        '**/*.d.ts',
        '**/*.{test,spec,mock,mocks}.{js,jsx,ts,tsx,mts,cts,mjs,cjs}',
        '**/{__tests__,__mocks__,testSupport,fixtures}/**',
        '{apps/webapp/{bin,src},apps/server,tools}/**/test/**',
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
