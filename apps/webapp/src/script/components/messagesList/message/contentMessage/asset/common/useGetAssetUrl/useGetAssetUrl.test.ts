/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import '../../../../../../../../../test/vitest/reactActTestSetup';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {act, cleanup, renderHook} from '@testing-library/react';

import {AssetError} from '../../../../../../../repositories/assets/assetError';
import {AssetRemoteData} from '../../../../../../../repositories/assets/assetRemoteData';
import {AssetTransferState} from '../../../../../../../repositories/assets/assetTransferState';
import type {FileAsset} from '../../../../../../../repositories/entity/message/fileAsset';
import type {AssetUrl} from '../useAssetTransfer/useAssetTransfer';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../../../page/testSupport/rootContextTestSupport';

import {useGetAssetUrl} from './useGetAssetUrl';
import {translateForTest} from '../../../../../../../util/test/translateForTest';

type GetAssetUrl = (resource: AssetRemoteData) => Promise<AssetUrl>;
type Result = {current: {url: string | undefined; isLoading: boolean; isError: boolean}} | undefined;
type UseGetAssetUrlEnabledState = {
  isEnabled: boolean;
};

type UseGetAssetUrlTestFixture = Readonly<{
  asset: FileAsset;
  assetStatus: Mock<(transferState: AssetTransferState) => void>;
  assetUrl: AssetUrl;
  fireAndForgetInvoker: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
  getAssetUrl: Mock<GetAssetUrl>;
  onError: Mock<(error: Error) => void>;
  onSuccess: Mock<(url: string) => void>;
  rootProviderWrapper: ReturnType<typeof createRootProviderWrapperForTest>;
}>;

function createUseGetAssetUrlTestFixture(): UseGetAssetUrlTestFixture {
  const assetUrl: AssetUrl = {url: 'mock-asset-url', dispose: vi.fn()};
  const getAssetUrl = vi.fn<GetAssetUrl>().mockResolvedValue(assetUrl);
  const assetStatus = vi.fn<(transferState: AssetTransferState) => void>();
  const originalResource = new AssetRemoteData({
    assetKey: 'mock-asset-key',
    assetDomain: 'mock-asset-domain',
    assetToken: 'mock-asset-token',
  });
  const asset: FileAsset = {
    id: 'mock-asset-id',
    status: assetStatus,
    original_resource: vi.fn<() => AssetRemoteData>().mockReturnValue(originalResource),
  } as unknown as FileAsset;
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({fireAndForgetInvoker, translate: translateForTest}),
  );

  return {
    asset,
    assetStatus,
    assetUrl,
    fireAndForgetInvoker,
    getAssetUrl,
    onError: vi.fn<(error: Error) => void>(),
    onSuccess: vi.fn<(url: string) => void>(),
    rootProviderWrapper,
  };
}

describe('useGetAssetUrl', () => {
  let fixture: UseGetAssetUrlTestFixture;

  beforeEach(() => {
    fixture = createUseGetAssetUrlTestFixture();
  });

  afterEach(async () => {
    await act(async () => {
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });
    cleanup();
  });

  it('fetches asset URL when enabled', async () => {
    let result: Result;

    await act(async () => {
      const rendered = renderHook(
        () => {
          return useGetAssetUrl({
            asset: fixture.asset,
            isEnabled: true,
            getAssetUrl: fixture.getAssetUrl,
            onSuccess: fixture.onSuccess,
          });
        },
        {wrapper: fixture.rootProviderWrapper},
      );
      result = rendered.result;
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(fixture.assetStatus).toHaveBeenCalledWith(AssetTransferState.DOWNLOADING);
    expect(fixture.getAssetUrl).toHaveBeenCalled();
    expect(result?.current.url).toBe(fixture.assetUrl.url);
    expect(result?.current.isLoading).toBe(false);
    expect(fixture.onSuccess).toHaveBeenCalledWith(fixture.assetUrl.url);
    expect(fixture.assetStatus).toHaveBeenCalledWith(AssetTransferState.UPLOADED);
  });

  it('does not fetch when disabled', async () => {
    await act(async () => {
      renderHook(
        () => {
          return useGetAssetUrl({
            asset: fixture.asset,
            isEnabled: false,
            getAssetUrl: fixture.getAssetUrl,
          });
        },
        {wrapper: fixture.rootProviderWrapper},
      );
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(fixture.getAssetUrl).not.toHaveBeenCalled();
  });

  it('handles errors correctly', async () => {
    const mockError = new Error('Failed to fetch asset');
    const getAssetUrlWithError = vi.fn<GetAssetUrl>().mockRejectedValue(mockError);

    let result: Result;

    await act(async () => {
      const rendered = renderHook(
        () => {
          return useGetAssetUrl({
            asset: fixture.asset,
            isEnabled: true,
            getAssetUrl: getAssetUrlWithError,
            onError: fixture.onError,
          });
        },
        {wrapper: fixture.rootProviderWrapper},
      );
      result = rendered.result;
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(result?.current.isError).toBe(true);
    expect(result?.current.isLoading).toBe(false);
    expect(fixture.onError).toHaveBeenCalledWith(mockError);
  });

  it('ignores cancel errors', async () => {
    const cancelError = new Error('Operation cancelled');
    cancelError.name = AssetError.CANCEL_ERROR;
    const getAssetUrlWithCancel = vi.fn<GetAssetUrl>().mockRejectedValue(cancelError);

    let result: Result;

    await act(async () => {
      const rendered = renderHook(
        () => {
          return useGetAssetUrl({
            asset: fixture.asset,
            isEnabled: true,
            getAssetUrl: getAssetUrlWithCancel,
            onError: fixture.onError,
          });
        },
        {wrapper: fixture.rootProviderWrapper},
      );
      result = rendered.result;
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(result?.current.isError).toBe(false);
    expect(fixture.onError).not.toHaveBeenCalled();
  });

  it('does not fetch again if URL is already set', async () => {
    let rerender: () => void;

    await act(async () => {
      const rendered = renderHook(
        () => {
          return useGetAssetUrl({
            asset: fixture.asset,
            isEnabled: true,
            getAssetUrl: fixture.getAssetUrl,
          });
        },
        {wrapper: fixture.rootProviderWrapper},
      );

      rerender = rendered.rerender;
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(fixture.getAssetUrl).toHaveBeenCalledTimes(1);

    await act(async () => {
      rerender();
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(fixture.getAssetUrl).toHaveBeenCalledTimes(1);
  });

  it('updates asset status correctly through the lifecycle', async () => {
    await act(async () => {
      renderHook(
        () => {
          return useGetAssetUrl({
            asset: fixture.asset,
            isEnabled: true,
            getAssetUrl: fixture.getAssetUrl,
          });
        },
        {wrapper: fixture.rootProviderWrapper},
      );

      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(fixture.assetStatus).toHaveBeenNthCalledWith(1, AssetTransferState.DOWNLOADING);
    expect(fixture.assetStatus).toHaveBeenNthCalledWith(2, AssetTransferState.UPLOADED);
    expect(fixture.assetStatus).toHaveBeenCalledTimes(2);
  });

  it('handles disabled state change correctly', async () => {
    let rerender: (properties: UseGetAssetUrlEnabledState) => void;

    await act(async () => {
      const rendered = renderHook(
        (properties: UseGetAssetUrlEnabledState) => {
          return useGetAssetUrl({
            asset: fixture.asset,
            isEnabled: properties.isEnabled,
            getAssetUrl: fixture.getAssetUrl,
          });
        },
        {initialProps: {isEnabled: false}, wrapper: fixture.rootProviderWrapper},
      );
      rerender = rendered.rerender;
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(fixture.getAssetUrl).not.toHaveBeenCalled();

    await act(async () => {
      rerender({isEnabled: true});
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(fixture.getAssetUrl).toHaveBeenCalledTimes(1);
  });

  it('calls onSuccess with the asset URL when fetch succeeds', async () => {
    await act(async () => {
      renderHook(
        () => {
          return useGetAssetUrl({
            asset: fixture.asset,
            isEnabled: true,
            getAssetUrl: fixture.getAssetUrl,
            onSuccess: fixture.onSuccess,
          });
        },
        {wrapper: fixture.rootProviderWrapper},
      );
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(fixture.onSuccess).toHaveBeenCalledTimes(1);
    expect(fixture.onSuccess).toHaveBeenCalledWith(fixture.assetUrl.url);
  });

  it('calls onError with the error when fetch fails', async () => {
    const mockError = new Error('Failed to fetch asset');
    const getAssetUrlWithError = vi.fn<GetAssetUrl>().mockRejectedValue(mockError);

    await act(async () => {
      renderHook(
        () => {
          return useGetAssetUrl({
            asset: fixture.asset,
            isEnabled: true,
            getAssetUrl: getAssetUrlWithError,
            onError: fixture.onError,
          });
        },
        {wrapper: fixture.rootProviderWrapper},
      );
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(fixture.onError).toHaveBeenCalledTimes(1);
    expect(fixture.onError).toHaveBeenCalledWith(mockError);
  });

  it('does not call onError for cancel errors', async () => {
    const cancelError = new Error('Operation cancelled');
    cancelError.name = AssetError.CANCEL_ERROR;
    const getAssetUrlWithCancel = vi.fn<GetAssetUrl>().mockRejectedValue(cancelError);

    await act(async () => {
      renderHook(
        () => {
          return useGetAssetUrl({
            asset: fixture.asset,
            isEnabled: true,
            getAssetUrl: getAssetUrlWithCancel,
            onError: fixture.onError,
          });
        },
        {wrapper: fixture.rootProviderWrapper},
      );
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(fixture.onError).not.toHaveBeenCalled();
  });

  it('sets isLoading to true during fetch and false after completion', async () => {
    const assetUrlRequest = Promise.withResolvers<AssetUrl>();
    const getAssetUrlSlow = vi.fn<GetAssetUrl>(() => {
      return assetUrlRequest.promise;
    });
    let result: Result;

    try {
      const rendered = renderHook(
        () => {
          return useGetAssetUrl({
            asset: fixture.asset,
            isEnabled: true,
            getAssetUrl: getAssetUrlSlow,
          });
        },
        {wrapper: fixture.rootProviderWrapper},
      );
      result = rendered.result;

      expect(result.current.isLoading).toBe(true);
    } finally {
      await act(async () => {
        assetUrlRequest.resolve(fixture.assetUrl);
        await fixture.fireAndForgetInvoker.waitUntilAllSettled();
      });
    }

    expect(result?.current.isLoading).toBe(false);
  });

  it('sets asset status to UPLOADED even when an error occurs', async () => {
    const mockError = new Error('Failed to fetch asset');
    const getAssetUrlWithError = vi.fn<GetAssetUrl>().mockRejectedValue(mockError);

    await act(async () => {
      renderHook(
        () => {
          return useGetAssetUrl({
            asset: fixture.asset,
            isEnabled: true,
            getAssetUrl: getAssetUrlWithError,
          });
        },
        {wrapper: fixture.rootProviderWrapper},
      );
      await fixture.fireAndForgetInvoker.waitUntilAllSettled();
    });

    // Verify status was set to DOWNLOADING first, then UPLOADED in finally block
    expect(fixture.assetStatus).toHaveBeenCalledWith(AssetTransferState.DOWNLOADING);
    expect(fixture.assetStatus).toHaveBeenCalledWith(AssetTransferState.UPLOADED);
    expect(fixture.assetStatus).toHaveBeenCalledTimes(2);
  });
});
