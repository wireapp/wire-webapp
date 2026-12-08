/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import {nodePlatform} from '../../../apiClient/shims/node/platform';

import {v4 as uuidv4} from 'uuid';
import {noop} from 'noop-esm';

import {APIClient} from '../../../apiClient/apiClient';

import {AssetService} from './assetService';
import {createExecutingFireAndForgetInvokerForTest as createExecutingFireAndForgetInvokerForCoreTest} from '../../../commons/util/testUtils';
import {crypto as nodeCrypto} from '../../cryptography/assetCryptography/crypto.node';

describe('AssetService', () => {
  describe('downloadRawAsset', () => {
    it('downloads remote assets and passes the progress callback as the final argument', () => {
      using apiClient = new APIClient({
        platform: nodePlatform,
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForCoreTest(),
      });
      const assetService = new AssetService(apiClient, nodeCrypto);
      const progressCallback = vi.fn();
      const request = {
        cancel: noop,
        response: Promise.resolve({buffer: new ArrayBuffer(0)}),
      };
      const getAssetSpy = vi.spyOn(apiClient.api.asset, 'getAsset').mockReturnValue(request);
      const assetData = {
        assetKey: uuidv4(),
        assetDomain: 'asset-server.test.wire.com',
        assetToken: 'asset-token',
      };

      assetService.downloadRawAsset(assetData, progressCallback);

      expect(getAssetSpy).toHaveBeenCalledWith(
        assetData.assetKey,
        assetData.assetDomain,
        assetData.assetToken,
        progressCallback,
      );
    });
  });

  describe('"uploadAsset"', () => {
    it('builds an encrypted asset payload', async () => {
      using apiClient = new APIClient({
        platform: nodePlatform,
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForCoreTest(),
      });
      const assetService = new AssetService(apiClient, nodeCrypto);

      const assetServerData = {
        domain: 'asset-server.test.wire.com',
        key: `3-2-${uuidv4()}`,
        token: uuidv4(),
        expires: '',
      };

      vi.spyOn(apiClient.api.asset, 'postAsset').mockReturnValue({
        cancel: noop,
        response: Promise.resolve(assetServerData),
      });

      const asset = await (await assetService.uploadAsset(Buffer.from([1, 2, 3]))).response;

      expect(asset).toEqual(
        expect.objectContaining({
          key: assetServerData.key,
          keyBytes: expect.any(Buffer),
          sha256: expect.any(Buffer),
          token: assetServerData.token,
        }),
      );
    });

    it('allows cancelling asset upload', async () => {
      using apiClient = new APIClient({
        platform: nodePlatform,
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForCoreTest(),
      });
      const assetService = new AssetService(apiClient, nodeCrypto);

      const apiUpload = {
        cancel: vi.fn(),
        response: Promise.resolve({} as any),
      };

      vi.spyOn(apiClient.api.asset, 'postAsset').mockReturnValue(apiUpload);

      const asset = await assetService.uploadAsset(Buffer.from([1, 2, 3]));
      asset.cancel();
      expect(apiUpload.cancel).toHaveBeenCalled();
    });

    it('exposes upload progress', async () => {
      using apiClient = new APIClient({
        platform: nodePlatform,
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForCoreTest(),
      });
      const assetService = new AssetService(apiClient, nodeCrypto);

      const apiUpload = {
        cancel: vi.fn(),
        response: Promise.resolve({} as any),
      };

      vi.spyOn(apiClient.api.asset, 'postAsset').mockImplementation((_asset, _options, progressCallback) => {
        progressCallback?.(1);
        return apiUpload;
      });

      const onProgress = vi.fn();
      await assetService.uploadAsset(Buffer.from([1, 2, 3]), {}, onProgress);
      expect(onProgress).toHaveBeenCalledWith(1);
    });
  });
});
