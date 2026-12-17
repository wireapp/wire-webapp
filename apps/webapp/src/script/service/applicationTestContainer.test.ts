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

/** @vitest-environment jsdom */

import '../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {afterAll, describe, expect, it, vi} from 'vitest';
import {container} from 'tsyringe';

import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../commons/util/testUtils';
import {CookieStore} from '../apiClient/auth/cookieStore';
import {registerApplicationTestServices} from '../util/test/registerApplicationTestServices';
import {APIClient} from './apiClientSingleton';
import {Core} from './coreSingleton';

const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
const applicationContainer = container.createChildContainer();
const initialCookieRefreshListenerCount = CookieStore.emitter.listenerCount(CookieStore.TOPIC.COOKIE_REFRESH);
const disposeApplicationTestServices = registerApplicationTestServices({
  apiClientToken: APIClient,
  container: applicationContainer,
  coreToken: Core,
  createApiClient: (): APIClient => {
    return new APIClient({fireAndForgetInvoker});
  },
  createCore: (apiClient: APIClient): Core => {
    return new Core(apiClient, fireAndForgetInvoker);
  },
});

describe('application test container', () => {
  afterAll(async () => {
    disposeApplicationTestServices();
    await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);

    expect(CookieStore.emitter.listenerCount(CookieStore.TOPIC.COOKIE_REFRESH)).toBe(initialCookieRefreshListenerCount);
  });

  it('recreates singleton services after clearing instances and injects the replacement API client', async () => {
    const originalApiClient = applicationContainer.resolve(APIClient);
    const originalCore = applicationContainer.resolve(Core);
    const originalWebSocketListenerCount = vi.spyOn(originalApiClient.transport.ws, 'listenerCount').mockReturnValue(0);

    expect(applicationContainer.resolve(APIClient)).toBe(originalApiClient);
    expect(applicationContainer.resolve(Core)).toBe(originalCore);
    expect(CookieStore.emitter.listenerCount(CookieStore.TOPIC.COOKIE_REFRESH)).toBe(
      initialCookieRefreshListenerCount + 1,
    );

    applicationContainer.clearInstances();

    const replacementApiClient = applicationContainer.resolve(APIClient);
    const replacementCore = applicationContainer.resolve(Core);
    const replacementWebSocketListenerCount = vi
      .spyOn(replacementApiClient.transport.ws, 'listenerCount')
      .mockReturnValue(0);

    try {
      expect(replacementApiClient).not.toBe(originalApiClient);
      expect(replacementCore).not.toBe(originalCore);
      expect(CookieStore.emitter.listenerCount(CookieStore.TOPIC.COOKIE_REFRESH)).toBe(
        initialCookieRefreshListenerCount + 2,
      );

      await expect(replacementCore.isWebsocketHealthy()).resolves.toBe(false);
      expect(replacementWebSocketListenerCount).toHaveBeenCalledTimes(1);
      expect(originalWebSocketListenerCount).not.toHaveBeenCalled();
    } finally {
      originalWebSocketListenerCount.mockRestore();
      replacementWebSocketListenerCount.mockRestore();
    }
  });
});
