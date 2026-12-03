/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

import type {Config} from 'jest';
import {createRequire} from 'node:module';

// The shared root Jest configuration remains CommonJS until the Jest migration.
const rootJestConfiguration = createRequire(import.meta.url)('../../jest.config.js') as Pick<
  Config,
  'coverageReporters' | 'reporters'
>;

process.env.TZ = 'UTC';

const esmPackagesToTransform = [
  '@enormora/fire-and-forget',
  'true-myth',
  'ts-extras',
  'p-timeout',
  'p-queue',
  'eventemitter3',
  'p-cancelable',
  'noop-esm',
  'uuid',
  '@enormora/objectory',
  '@enormora/clock',
  '@sindresorhus/is',
  '@stablelib/utf8',
  '@faker-js/faker',
  '@vitest/spy',
  'keyboardjs',
];

const config: Config = {
  displayName: 'webapp',
  preset: '../../jest.preset.js',
  collectCoverageFrom: [
    'src/script/**/*.{ts,tsx}',
    '!src/script/util/test/**/*.*',
    '!src/script/core/**',
    '!src/script/apiClient/**',
    '!src/script/commons/**',
    '!src/script/uiKit/**',
  ],
  cacheDirectory: '../../target/jest/cache',
  coverageDirectory: '../../target/coverage/apps/webapp',
  coverageReporters: rootJestConfiguration.coverageReporters,
  coverageThreshold: {
    global: {
      branches: 39,
      functions: 43,
      lines: 48,
      statements: 48,
    },
  },
  // Must be in sync with tsconfig.json >> paths
  moduleNameMapper: {
    '^@enormora/clock/clock$': '<rootDir>/../../node_modules/@enormora/clock/clock.entry-point.js',
    '^@enormora/clock/deterministic-clock$': '<rootDir>/../../node_modules/@enormora/clock/deterministic-clock.js',
    '^@enormora/fire-and-forget$': '<rootDir>/../../node_modules/@enormora/fire-and-forget/index.js',
    '^react$': '<rootDir>/../../node_modules/react',
    '^react/(.*)$': '<rootDir>/../../node_modules/react/$1',
    '.*\\.glsl': 'jest-transform-stub',
  },
  reporters: rootJestConfiguration.reporters,
  resolver: '<rootDir>/jest.resolver.cjs',
  setupFilesAfterEnv: ['<rootDir>/setupTests.js'],
  testEnvironment: 'jsdom',
  testEnvironmentOptions: {
    customExportConditions: ['node', 'node-addons', 'require', 'import', 'default'],
  },
  testPathIgnorePatterns: [
    '<rootDir>/server',
    '<rootDir>/.yalc',
    '<rootDir>/test/e2eTests',
    '<rootDir>/src/script/core/',
    '<rootDir>/src/script/apiClient/',
    '<rootDir>/src/script/commons/',
    '<rootDir>/src/script/uiKit/',
  ],
  modulePathIgnorePatterns: ['<rootDir>/test/core/__mocks__/'],
  testRunner: 'jest-jasmine2',
  // Some dependencies are ESM and/or expose only package.json exports import conditions.
  // Jest still needs help resolving and transforming them in this CommonJS-ish test setup.
  transformIgnorePatterns: [`/node_modules/(?!(${esmPackagesToTransform.join('|')})/)`],
  // Override transform to use babel-jest for webapp (uses React automatic runtime with Emotion)
  transform: {
    '^.+\\.mjs$': 'babel-jest',
    '^.+\\.mts$': 'babel-jest',
    '^.+\\.[tj]sx?$': 'babel-jest',
  },
};

export default config;
