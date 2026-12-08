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
import type {Mock} from '@vitest/spy';

import type {formatLocale} from '../../../src/script/util/timeUtil';
import type {checkFileSharingPermission} from '../../../src/script/components/conversation/utils/checkFileSharingPermission';

type VitestMockingApi = typeof import('vitest').vi;

const vitestMockingApi = (globalThis as typeof globalThis & {readonly vi?: VitestMockingApi}).vi;

function createFileSharingPermissionMock(): {
  readonly checkFileSharingPermission: Mock<typeof checkFileSharingPermission>;
} {
  const checkFileSharingPermissionMock = fn<typeof checkFileSharingPermission>();
  checkFileSharingPermissionMock.mockImplementation(callback => {
    return callback;
  });

  return {
    checkFileSharingPermission: checkFileSharingPermissionMock,
  };
}

function createTimeUtilMock(): {readonly formatLocale: Mock<typeof formatLocale>} {
  return {formatLocale: fn<typeof formatLocale>()};
}

if (typeof jest !== 'undefined') {
  jest.doMock(
    '../../../src/script/components/conversation/utils/checkFileSharingPermission',
    createFileSharingPermissionMock,
  );
  jest.doMock('../../../src/script/util/timeUtil', createTimeUtilMock);
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock(
    '../../../src/script/components/conversation/utils/checkFileSharingPermission',
    createFileSharingPermissionMock,
  );
  vitestMockingApi.doMock('../../../src/script/util/timeUtil', createTimeUtilMock);
} else {
  throw new Error('Expected Jest or Vitest to register file-paste mocks');
}
