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

import 'core-js/full/reflect';
import 'core-js/stable/structured-clone';
import 'fake-indexeddb/auto';

import '@testing-library/jest-dom/vitest';

import './reactActTestSetup';
import './testIdAttributeTestSetup';
import '../../src/script/util/test/mock/wireEnvMock';
import './teamStateTestSetup';

import {act} from '@testing-library/react';
import {container} from 'tsyringe';
import {afterAll, vi} from 'vitest';

import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../src/script/commons/util/testUtils';
import {APIClient} from '../../src/script/service/apiClientSingleton';
import {Core} from '../../src/script/service/coreSingleton';
import {registerApplicationTestServices} from '../../src/script/util/test/registerApplicationTestServices';

type AxiosMockFunction = ReturnType<typeof vi.fn>;

type AxiosTestDouble = {
  readonly interceptors: {
    readonly request: {readonly eject: AxiosMockFunction; readonly use: AxiosMockFunction};
    readonly response: {readonly eject: AxiosMockFunction; readonly use: AxiosMockFunction};
  };
  readonly request: AxiosMockFunction;
};

vi.mock('axios', () => {
  function createAxiosTestDouble(): AxiosTestDouble {
    return {
      interceptors: {
        request: {eject: vi.fn(), use: vi.fn()},
        response: {eject: vi.fn(), use: vi.fn()},
      },
      request: vi.fn(),
    };
  }

  const axiosTestDouble = createAxiosTestDouble();

  return {default: {...axiosTestDouble, create: createAxiosTestDouble}};
});

const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
const disposeApplicationTestServices = registerApplicationTestServices({
  apiClientToken: APIClient,
  container,
  coreToken: Core,
  createApiClient() {
    return new APIClient({fireAndForgetInvoker});
  },
  createCore(apiClient) {
    return new Core(apiClient, fireAndForgetInvoker);
  },
});

afterAll(async () => {
  disposeApplicationTestServices();
  await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);

  await act(async () => {
    await new Promise<void>(resolveAnimationFrame => {
      window.requestAnimationFrame(() => {
        resolveAnimationFrame();
      });
    });
  });
});
