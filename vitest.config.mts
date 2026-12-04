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

import {defineConfig} from 'vitest/config';

const repositoryRoot = import.meta.dirname;
const webappSource = 'apps/webapp/src/script';
const coreTestDirectory = 'apps/webapp/test/core';
const serverCoverage = 'apps/server/{*,configuration/**/*,routes/**/*,util/**/*}.{js,ts}';

export default defineConfig({
  root: repositoryRoot,
  cacheDir: resolve(repositoryRoot, 'target/vitest/cache'),
  oxc: {decorator: {legacy: true, emitDecoratorMetadata: false}},
  test: {
    globals: false,
    env: {TZ: 'UTC'},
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
          clearMocks: true,
          include: [
            'tools/**/*.test.{ts,mts}',
            'apps/server/**/*.{test,spec}.{js,jsx,ts,tsx,mts,cts,mjs,cjs}',
            `${webappSource}/apiClient/**/__tests__/**/*.{js,jsx,ts,tsx}`,
            `${webappSource}/apiClient/**/*.{spec,test}.{js,jsx,ts,tsx}`,
            `${webappSource}/applicationPeriodicChecks/clientVersionCheckResponseSchema.test.ts`,
            `${webappSource}/featureToggles/{startupFeatureToggleNames,startupFeatureToggleQueryParameters,startupFeatureToggles}.test.ts`,
            `${webappSource}/guards/**/*.test.{ts,tsx}`,
            `${webappSource}/logger/{browserLogExportPolicy,createLogWorkerClient,getSafeNotificationErrorDetails,logSanitization}.test.ts`,
            `${webappSource}/observability/createApplicationStartupReport.test.ts`,
            `${webappSource}/publicBuild/**/*.test.{ts,tsx}`,
            `${webappSource}/service/utils/systemCryptoWrapper.test.ts`,
            `${webappSource}/telemetry/appInit/appInitTimings.test.ts`,
            `${webappSource}/util/{qualifiedId,toError,stringUtil,timeUtil}.test.ts`,
            `${webappSource}/util/{entropy,featureUtil,markdownUtil,removeClientFromUserClientMap}.test.ts`,
            `${webappSource}/util/test/createCoreTestFixture.test.ts`,
            'apps/webapp/bin/**/*.{test,spec}.{js,jsx,ts,tsx,mts,cts,mjs,cjs}',
            'apps/webapp/test/rspackSmoke/**/*.{test,spec}.{js,jsx,ts,tsx,mts,cts,mjs,cjs}',
          ],
          exclude: ['**/dist/**', '**/build/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'core-lib',
          environment: 'node',
          globals: true,
          clearMocks: true,
          // Use the Core Jest SDK fixture for tests with controlled Core Crypto dependencies.
          alias: [
            {
              find: /^@wireapp\/core-crypto$/,
              replacement: resolve(repositoryRoot, coreTestDirectory, '__mocks__/@wireapp/core-crypto.ts'),
            },
          ],
          setupFiles: [`${coreTestDirectory}/coreTestSetup.ts`],
          include: [
            `${webappSource}/core/**/__tests__/**/*.{js,jsx,ts,tsx}`,
            `${webappSource}/core/**/*.{spec,test}.{js,jsx,ts,tsx}`,
          ],
        },
      },
      {
        extends: true,
        test: {
          name: 'browser',
          environment: 'jsdom',
          globals: true,
          clearMocks: true,
          include: [
            `${webappSource}/commons/**/__tests__/**/*.{js,jsx,ts,tsx,mts,cts,mjs,cjs}`,
            `${webappSource}/commons/**/*.{spec,test}.{js,jsx,ts,tsx,mts,cts,mjs,cjs}`,
            `${webappSource}/uiKit/**/{test,spec,*.test,*.spec}.{js,jsx,ts,tsx}`,
            `${webappSource}/util/test/uiKitThemeIntegration.test.tsx`,
          ],
        },
      },
      {
        extends: true,
        test: {
          name: 'webapp',
          environment: 'jsdom',
          globals: true,
          clearMocks: true,
          setupFiles: ['apps/webapp/test/vitest/webappTestSetup.ts'],
          include: [
            `${webappSource}/util/fileTypeUtil.test.ts`,
            `${webappSource}/service/applicationTestContainer.test.ts`,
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
