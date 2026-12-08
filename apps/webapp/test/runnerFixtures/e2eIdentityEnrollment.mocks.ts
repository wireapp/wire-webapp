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

import {vi} from 'vitest';

type VitestMockingApi = typeof import('vitest').vi;

const vitestMockingApi = (globalThis as typeof globalThis & {readonly vi?: VitestMockingApi}).vi;

function createOIDCServiceInstanceMock(): Record<string, unknown> {
  return {
    clearProgress: vi.fn(),
    handleAuthentication: vi.fn().mockResolvedValue({}),
    handleSilentAuthentication: vi.fn().mockResolvedValue({
      id_token: 'ID_TOKEN',
      access_token: 'ACCESS_TOKEN',
      refresh_token: 'REFRESH_TOKEN  ',
      token_type: 'auth',
      profile: 'sub',
    }),
  };
}

function createOIDCServiceModuleMock(): Record<string, unknown> {
  return {
    OIDCService: vi.fn(createOIDCServiceInstanceMock),
    getOIDCServiceInstance: vi.fn(),
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../src/script/e2eIdentity/oidcService/oidcService', createOIDCServiceModuleMock);
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock('../../src/script/e2eIdentity/oidcService/oidcService', createOIDCServiceModuleMock);
} else {
  throw new Error('Expected Jest or Vitest to register E2EI enrollment mocks');
}
