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

import {container} from 'tsyringe';

import {APIClient} from './apiClientSingleton';
import {Core} from './coreSingleton';

describe('application test container', () => {
  it('recreates singleton services after clearing instances and injects the replacement API client', async () => {
    const originalApiClient = container.resolve(APIClient);
    const originalCore = container.resolve(Core);
    const originalWebSocketListenerCount = jest
      .spyOn(originalApiClient.transport.ws, 'listenerCount')
      .mockReturnValue(0);

    expect(container.resolve(APIClient)).toBe(originalApiClient);
    expect(container.resolve(Core)).toBe(originalCore);

    container.clearInstances();

    const replacementApiClient = container.resolve(APIClient);
    const replacementCore = container.resolve(Core);
    const replacementWebSocketListenerCount = jest
      .spyOn(replacementApiClient.transport.ws, 'listenerCount')
      .mockReturnValue(0);

    expect(replacementApiClient).not.toBe(originalApiClient);
    expect(replacementCore).not.toBe(originalCore);

    await expect(replacementCore.isWebsocketHealthy()).resolves.toBe(false);
    expect(replacementWebSocketListenerCount).toHaveBeenCalledTimes(1);
    expect(originalWebSocketListenerCount).not.toHaveBeenCalled();
  });
});
