/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import '../../../../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../../../../test/vitest/reactCleanupTestSetup';

import {act, renderHook, waitFor} from '@testing-library/react';
import {beforeAll, beforeEach, describe, expect, it, type Mocked, vi} from 'vitest';
import ko from 'knockout';

import {AssetRemoteData} from '../../../../../../../repositories/assets/assetRemoteData';
import {AssetRepository} from '../../../../../../../repositories/assets/assetRepository';
import {AssetTransferState} from '../../../../../../../repositories/assets/assetTransferState';
import {ContentMessage} from '../../../../../../../repositories/entity/message/contentMessage';
import {FileAsset} from '../../../../../../../repositories/entity/message/fileAsset';
import {translateForTest} from '../../../../../../../util/test/translateForTest';
import {createUuid} from '../../../../../../../util/uuid';

import {useAssetTransfer} from './useAssetTransfer';

const assetRepository = {
  getUploadProgress: vi.fn().mockReturnValue(
    ko.pureComputed(() => {
      return 0;
    }),
  ),
  load: vi.fn().mockResolvedValue(new Blob([], {type: 'image/png'})),
  cancelUpload: vi.fn(),
  downloadFile: vi.fn().mockResolvedValue(undefined),
} as unknown as Mocked<AssetRepository>;

describe('useAssetTransfer', () => {
  const message = new ContentMessage(createUuid(), translateForTest);
  const asset = new AssetRemoteData({
    assetKey: 'assetKey',
    assetDomain: 'domain',
    assetToken: 'assetToken',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    assetRepository.getUploadProgress.mockReturnValue(
      ko.pureComputed(() => {
        return 0;
      }),
    );
    assetRepository.load.mockResolvedValue(new Blob([], {type: 'image/png'}));
  });

  describe('getAssetUrl', () => {
    beforeAll(() => {
      vi.spyOn(window.URL, 'createObjectURL').mockReturnValue('assetUrl');
      vi.spyOn(window.URL, 'revokeObjectURL').mockReturnValue(undefined);
    });

    it('should return the asset url', async () => {
      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });
      const assetUrl = await result.current.getAssetUrl(asset);
      expect(assetUrl).toEqual({url: 'assetUrl', dispose: expect.any(Function)});
    });

    it('should return the asset url with accepted mime types', async () => {
      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });
      const assetUrl = await result.current.getAssetUrl(asset, ['image/png']);
      expect(assetUrl).toEqual({url: 'assetUrl', dispose: expect.any(Function)});
    });

    it('should throw an error if the asset could not be loaded', async () => {
      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });
      assetRepository.load.mockResolvedValueOnce(undefined);
      await expect(result.current.getAssetUrl(asset)).rejects.toThrow('Asset could not be loaded');
    });

    it('should throw an error if the mime type is not accepted', async () => {
      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });
      await expect(result.current.getAssetUrl(asset, ['image/jpeg'])).rejects.toThrow(
        'Mime type not accepted "image/png"',
      );
    });

    it('rejects every MIME type when the supplied allowlist is empty', async () => {
      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });

      await expect(result.current.getAssetUrl(asset, [])).rejects.toThrow('Mime type not accepted "image/png"');
    });

    it('accepts a zero-byte blob with an empty MIME type when no allowlist is supplied', async () => {
      assetRepository.load.mockResolvedValueOnce(new Blob([]));
      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });

      await expect(result.current.getAssetUrl(asset)).resolves.toEqual({
        url: 'assetUrl',
        dispose: expect.any(Function),
      });
    });

    it('should revoke object URL when dispose is called', async () => {
      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });
      const assetUrl = await result.current.getAssetUrl(asset);
      assetUrl.dispose();
      expect(window.URL.revokeObjectURL).toHaveBeenCalledWith('assetUrl');
    });

    it('should keep a stable getAssetUrl reference between re-renders', () => {
      const {result, rerender} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });

      const initialGetAssetUrl = result.current.getAssetUrl;

      rerender();

      expect(result.current.getAssetUrl).toBe(initialGetAssetUrl);
    });

    it('should return a new getAssetUrl reference when assetRepository changes', () => {
      const otherAssetRepository = {
        getUploadProgress: vi.fn().mockReturnValue(
          ko.pureComputed(() => {
            return 0;
          }),
        ),
        load: vi.fn().mockResolvedValue(new Blob([], {type: 'image/png'})),
        cancelUpload: vi.fn(),
        downloadFile: vi.fn().mockResolvedValue(undefined),
      } as unknown as Mocked<AssetRepository>;

      const {result, rerender} = renderHook(
        ({repository}) => {
          return useAssetTransfer(message, repository);
        },
        {
          initialProps: {repository: assetRepository},
        },
      );

      const initialGetAssetUrl = result.current.getAssetUrl;

      rerender({repository: otherAssetRepository});

      expect(result.current.getAssetUrl).not.toBe(initialGetAssetUrl);
    });
  });

  describe('upload progress', () => {
    it('should track upload progress changes', async () => {
      const progressObservable = ko.observable(0);
      const progressComputed = ko.pureComputed(() => {
        return progressObservable();
      });
      assetRepository.getUploadProgress.mockReturnValue(progressComputed);

      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });

      expect(result.current.uploadProgress).toBe(0);

      act(() => {
        progressObservable(50);
      });
      await waitFor(() => {
        expect(result.current.uploadProgress).toBe(50);
      });

      act(() => {
        progressObservable(100);
      });
      await waitFor(() => {
        expect(result.current.uploadProgress).toBe(100);
      });
    });

    it('should indicate uploading state when upload progress is active', async () => {
      const progressObservable = ko.observable(50);
      const progressComputed = ko.pureComputed(() => {
        return progressObservable();
      });
      assetRepository.getUploadProgress.mockReturnValue(progressComputed);

      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });

      await waitFor(() => {
        expect(result.current.isUploading).toBe(true);
      });
      expect(result.current.transferState).toBe(AssetTransferState.UPLOADING);
    });
  });

  describe('cancelUpload', () => {
    it('preserves the cancellation promise returned by the repository', async () => {
      const cancellation = Promise.resolve();
      assetRepository.cancelUpload.mockImplementationOnce(() => {
        return cancellation;
      });
      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });

      expect(result.current.cancelUpload()).toBe(cancellation);
      await cancellation;
    });

    it('returns undefined without cancellation or progress subscriptions when the message is absent', () => {
      const {result} = renderHook(() => {
        return useAssetTransfer(undefined, assetRepository);
      });

      expect(result.current.cancelUpload()).toBeUndefined();
      expect(assetRepository.cancelUpload).not.toHaveBeenCalled();
      expect(assetRepository.getUploadProgress).not.toHaveBeenCalled();
    });
    it('should call assetRepository.cancelUpload with message id', () => {
      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });
      result.current.cancelUpload();
      expect(assetRepository.cancelUpload).toHaveBeenCalledWith(message.id);
    });

    it('should not throw when message is undefined', () => {
      const {result} = renderHook(() => {
        return useAssetTransfer(undefined, assetRepository);
      });
      expect(() => {
        return result.current.cancelUpload();
      }).not.toThrow();
    });
  });

  describe('downloadAsset', () => {
    it('should call assetRepository.downloadFile with the asset', async () => {
      const fileAsset = new FileAsset();
      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });
      await result.current.downloadAsset(fileAsset);
      expect(assetRepository.downloadFile).toHaveBeenCalledWith(fileAsset);
    });
  });

  describe('transfer state flags', () => {
    it('should indicate uploaded state', () => {
      const fileAsset = new FileAsset();
      fileAsset.status(AssetTransferState.UPLOADED);
      vi.spyOn(message, 'getFirstAsset').mockReturnValue(fileAsset);
      assetRepository.getUploadProgress.mockReturnValue(
        ko.pureComputed(() => {
          return -1;
        }),
      );

      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });
      expect(result.current.isUploaded).toBe(true);
      expect(result.current.isUploading).toBe(false);
      expect(result.current.isDownloading).toBe(false);
    });

    it('should indicate downloading state', () => {
      const fileAsset = new FileAsset();
      fileAsset.status(AssetTransferState.DOWNLOADING);
      vi.spyOn(message, 'getFirstAsset').mockReturnValue(fileAsset);
      assetRepository.getUploadProgress.mockReturnValue(
        ko.pureComputed(() => {
          return -1;
        }),
      );

      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });
      expect(result.current.isDownloading).toBe(true);
      expect(result.current.isUploading).toBe(false);
      expect(result.current.isUploaded).toBe(false);
    });

    it('should indicate pending upload state', () => {
      const fileAsset = new FileAsset();
      fileAsset.status(AssetTransferState.UPLOAD_PENDING);
      vi.spyOn(message, 'getFirstAsset').mockReturnValue(fileAsset);
      assetRepository.getUploadProgress.mockReturnValue(
        ko.pureComputed(() => {
          return -1;
        }),
      );

      const {result} = renderHook(() => {
        return useAssetTransfer(message, assetRepository);
      });
      expect(result.current.isPendingUpload).toBe(true);
      expect(result.current.isUploading).toBe(false);
    });
  });
});
