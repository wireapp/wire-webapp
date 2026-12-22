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

import {describe, expect, it, vi} from 'vitest';
import ky from 'ky';
import type {KyInstance} from 'ky';

import {
  reloadClientVersionCheckAction,
  successfulClientVersionCheckHttpStatusCode,
  upgradeRequiredHttpStatusCode,
} from './clientVersionCheckResponseSchema';
import {runClientVersionCheck} from './runClientVersionCheck';

describe('runClientVersionCheck', () => {
  it.each([
    {statusCode: successfulClientVersionCheckHttpStatusCode, body: undefined, expectedForceReload: false},
    {
      statusCode: upgradeRequiredHttpStatusCode,
      body: JSON.stringify({action: reloadClientVersionCheckAction}),
      expectedForceReload: true,
    },
  ])('sends the client asset version and reads the $statusCode response with Ky', async responseCase => {
    let actualRequest: Request | undefined;
    const setDoesApplicationNeedForceReload = vi.fn();
    const kyInstance = ky.create({
      baseUrl: 'https://wire.example',
      retry: 0,
      async fetch(request) {
        actualRequest = request;
        return new Response(responseCase.body, {
          status: responseCase.statusCode,
          headers: responseCase.body === undefined ? undefined : {'content-type': 'application/json'},
        });
      },
    });

    await runClientVersionCheck({
      ky: kyInstance,
      clientAssetVersion: 'main-aaaaaaa',
      setDoesApplicationNeedForceReload,
    });

    expect(actualRequest?.method).toBe('GET');
    expect(actualRequest?.url).toBe('https://wire.example/client-version-check');
    expect(actualRequest?.headers.get('Wire-Client-Version')).toBe('main-aaaaaaa');
    expect(setDoesApplicationNeedForceReload).toHaveBeenCalledExactlyOnceWith(responseCase.expectedForceReload);
  });

  it('requests the client version check route', async () => {
    const clientAssetVersion = 'main-aaaaaaa';
    const setDoesApplicationNeedForceReload = vi.fn();
    const kyInstance = {
      get: vi.fn(() => {
        return Promise.resolve({
          status: successfulClientVersionCheckHttpStatusCode,
          json: vi.fn(),
        } as unknown as Response);
      }),
    } as unknown as KyInstance;

    await runClientVersionCheck({ky: kyInstance, clientAssetVersion, setDoesApplicationNeedForceReload});

    expect(kyInstance.get).toHaveBeenCalledTimes(1);
    expect(kyInstance.get).toHaveBeenCalledWith('/client-version-check', {
      headers: {
        'Wire-Client-Version': clientAssetVersion,
      },
      throwHttpErrors: false,
    });
    expect(setDoesApplicationNeedForceReload).toHaveBeenCalledTimes(1);
    expect(setDoesApplicationNeedForceReload).toHaveBeenNthCalledWith(1, false);
  });

  it('sets force reload status to true when backend requires upgrade', async () => {
    const setDoesApplicationNeedForceReload = vi.fn();
    const kyInstance = {
      get: vi.fn(() => {
        return Promise.resolve({
          status: upgradeRequiredHttpStatusCode,
          json: vi.fn(() => {
            return Promise.resolve({action: reloadClientVersionCheckAction});
          }),
        } as unknown as Response);
      }),
    } as unknown as KyInstance;

    await runClientVersionCheck({
      ky: kyInstance,
      clientAssetVersion: 'main-aaaaaaa',
      setDoesApplicationNeedForceReload,
    });

    expect(setDoesApplicationNeedForceReload).toHaveBeenCalledTimes(1);
    expect(setDoesApplicationNeedForceReload).toHaveBeenCalledWith(true);
  });
});
