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

import {fn} from '@vitest/spy';

import {createAmplifyMockModule} from './amplify.mocks';

declare const vi: typeof import('vitest').vi;

export const windowTitleLoggerDebug = fn();

function createTsyringeMock(actualTsyringe: typeof import('tsyringe')): Readonly<Record<string, unknown>> {
  return {...actualTsyringe, container: {resolve: fn()}};
}

function createLoggerMock(): Readonly<Record<string, unknown>> {
  return {
    getLogger: fn(() => {
      return {debug: windowTitleLoggerDebug};
    }),
  };
}

function createConfigMock(): Readonly<Record<string, unknown>> {
  return {
    Config: {
      getConfig: fn(() => {
        return {BRAND_NAME: 'Wire'};
      }),
    },
  };
}

function createAppStateMock(
  actualAppState: typeof import('../../../src/script/page/useAppState'),
): Readonly<Record<string, unknown>> {
  return {...actualAppState, useAppState: fn()};
}

if (typeof jest !== 'undefined') {
  jest.doMock('amplify');
  jest.doMock('tsyringe', () => {
    return createTsyringeMock(jest.requireActual<typeof import('tsyringe')>('tsyringe'));
  });
  jest.doMock('../../../src/script/util/componentUtil');
  jest.doMock('../../../src/script/util/logger', createLoggerMock);
  jest.doMock('../../../src/script/config', createConfigMock);
  jest.doMock('../../../src/script/page/useAppState', () => {
    return createAppStateMock(jest.requireActual('../../../src/script/page/useAppState'));
  });
} else {
  vi.doMock('amplify', createAmplifyMockModule);
  vi.doMock('tsyringe', async () => {
    return createTsyringeMock(await vi.importActual<typeof import('tsyringe')>('tsyringe'));
  });
  vi.doMock('../../../src/script/util/componentUtil');
  vi.doMock('../../../src/script/util/logger', createLoggerMock);
  vi.doMock('../../../src/script/config', createConfigMock);
  vi.doMock('../../../src/script/page/useAppState', async () => {
    return createAppStateMock(await vi.importActual('../../../src/script/page/useAppState'));
  });
}
