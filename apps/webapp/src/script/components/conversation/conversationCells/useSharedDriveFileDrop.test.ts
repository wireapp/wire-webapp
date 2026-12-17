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

import '../../../util/test/mock/wireEnvMock';

import '../../../../../test/vitest/reactTestSetup';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {act, renderHook} from '@testing-library/react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import {Config} from '../../../config';
import {translateForTest} from '../../../util/test/translateForTest';

import type {SharedDriveUploadController} from './sharedDriveUploadController';
import {useSharedDriveFileDrop} from './useSharedDriveFileDrop';

const uploadPath = 'conversation-id@example.com';
const folderUploadPath = 'Folder';
const conversationQualifiedId = 'conversation-id@example.com';

const createFireAndForgetInvoker = (): FireAndForgetInvoker => {
  return {
    fireAndForget: vi.fn(),
    waitUntilAllSettled: vi.fn().mockResolvedValue(undefined),
  };
};

const createSharedDriveUploadController = (): SharedDriveUploadController => {
  return {
    upload: vi.fn().mockResolvedValue(undefined),
  } as unknown as SharedDriveUploadController;
};

describe('useSharedDriveFileDrop', () => {
  const defaultConfiguration = Config.getConfig();

  beforeEach(() => {
    vi.spyOn(Config, 'getConfig').mockReturnValue({
      ...defaultConfiguration,
      FEATURE: {
        ...defaultConfiguration.FEATURE,
        ALLOWED_FILE_UPLOAD_EXTENSIONS: ['.pdf'],
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects a dropped file that is not allowed by the restrictive upload extension config', () => {
    const fireAndForgetInvoker = createFireAndForgetInvoker();
    const sharedDriveUploadController = createSharedDriveUploadController();
    const showFileDropzoneError = vi.fn();
    const onRefresh = vi.fn();
    const file = new File(['content'], 'malware.exe', {type: 'application/octet-stream'});
    const {result} = renderHook(() => {
      return useSharedDriveFileDrop({
        conversationQualifiedId,
        fireAndForgetInvoker,
        isInRecycleBin: false,
        isUploadFilesEnabled: true,
        onRefresh,
        sharedDriveUploadController,
        showFileDropzoneError,
        translate: translateForTest,
        uploadPath,
      });
    });

    act(() => {
      return result.current([file]);
    });

    expect(fireAndForgetInvoker.fireAndForget).not.toHaveBeenCalled();
    expect(sharedDriveUploadController.upload).not.toHaveBeenCalled();
    expect(showFileDropzoneError).toHaveBeenCalledWith(
      expect.objectContaining({
        invalidFiles: [file],
        message: 'sharedDriveDropUnsupportedFileMessage',
        title: 'conversationFileUploadFailedHeading',
      }),
    );
  });

  it.each([
    ['document.pdf', 'application/pdf'],
    ['archive.zip', 'application/zip'],
    ['report.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ])('starts upload for a dropped %s file allowed by the upload extension config', async (fileName, fileType) => {
    vi.spyOn(Config, 'getConfig').mockReturnValue({
      ...defaultConfiguration,
      FEATURE: {
        ...defaultConfiguration.FEATURE,
        ALLOWED_FILE_UPLOAD_EXTENSIONS: ['.pdf', '.zip', '.docx'],
      },
    });
    const fireAndForgetInvoker = createFireAndForgetInvoker();
    const sharedDriveUploadController = createSharedDriveUploadController();
    const showFileDropzoneError = vi.fn();
    const onRefresh = vi.fn();
    const file = new File(['content'], fileName, {type: fileType});
    const {result} = renderHook(() => {
      return useSharedDriveFileDrop({
        conversationQualifiedId,
        fireAndForgetInvoker,
        isInRecycleBin: false,
        isUploadFilesEnabled: true,
        onRefresh,
        sharedDriveUploadController,
        showFileDropzoneError,
        translate: translateForTest,
        uploadPath,
      });
    });

    act(() => {
      return result.current([file]);
    });

    expect(showFileDropzoneError).not.toHaveBeenCalled();
    expect(fireAndForgetInvoker.fireAndForget).toHaveBeenCalledTimes(1);
    const uploadAction = (fireAndForgetInvoker.fireAndForget as Mock).mock.calls[0][0];
    await uploadAction();
    expect(sharedDriveUploadController.upload).toHaveBeenCalledWith(
      [file],
      uploadPath,
      onRefresh,
      conversationQualifiedId,
    );
  });

  it('starts upload for any dropped file when the upload extension config allows all files', async () => {
    vi.spyOn(Config, 'getConfig').mockReturnValue({
      ...defaultConfiguration,
      FEATURE: {
        ...defaultConfiguration.FEATURE,
        ALLOWED_FILE_UPLOAD_EXTENSIONS: ['*'],
      },
    });
    const fireAndForgetInvoker = createFireAndForgetInvoker();
    const sharedDriveUploadController = createSharedDriveUploadController();
    const showFileDropzoneError = vi.fn();
    const onRefresh = vi.fn();
    const file = new File(['content'], 'installer.exe', {type: 'application/octet-stream'});
    const {result} = renderHook(() => {
      return useSharedDriveFileDrop({
        conversationQualifiedId,
        fireAndForgetInvoker,
        isInRecycleBin: false,
        isUploadFilesEnabled: true,
        onRefresh,
        sharedDriveUploadController,
        showFileDropzoneError,
        translate: translateForTest,
        uploadPath,
      });
    });

    act(() => {
      return result.current([file]);
    });

    expect(showFileDropzoneError).not.toHaveBeenCalled();
    expect(fireAndForgetInvoker.fireAndForget).toHaveBeenCalledTimes(1);
    const uploadAction = (fireAndForgetInvoker.fireAndForget as Mock).mock.calls[0][0];
    await uploadAction();
    expect(sharedDriveUploadController.upload).toHaveBeenCalledWith(
      [file],
      uploadPath,
      onRefresh,
      conversationQualifiedId,
    );
  });

  it('rejects dropped files when uploads are disabled by permissions', () => {
    const fireAndForgetInvoker = createFireAndForgetInvoker();
    const sharedDriveUploadController = createSharedDriveUploadController();
    const showFileDropzoneError = vi.fn();
    const onRefresh = vi.fn();
    const file = new File(['content'], 'document.pdf', {type: 'application/pdf'});
    const {result} = renderHook(() => {
      return useSharedDriveFileDrop({
        conversationQualifiedId,
        fireAndForgetInvoker,
        isInRecycleBin: false,
        isUploadFilesEnabled: false,
        onRefresh,
        sharedDriveUploadController,
        showFileDropzoneError,
        translate: translateForTest,
        uploadPath,
      });
    });

    act(() => {
      return result.current([file]);
    });

    expect(fireAndForgetInvoker.fireAndForget).not.toHaveBeenCalled();
    expect(sharedDriveUploadController.upload).not.toHaveBeenCalled();
    expect(showFileDropzoneError).toHaveBeenCalledWith(
      expect.objectContaining({
        invalidFiles: [],
        message: 'conversationFileUploadRestrictedOverlayDescription',
        title: 'conversationFileUploadRestrictedOverlayTitle',
      }),
    );
  });

  it('starts upload at an explicit folder row target path', async () => {
    vi.spyOn(Config, 'getConfig').mockReturnValue({
      ...defaultConfiguration,
      FEATURE: {
        ...defaultConfiguration.FEATURE,
        ALLOWED_FILE_UPLOAD_EXTENSIONS: ['.pdf'],
      },
    });
    const fireAndForgetInvoker = createFireAndForgetInvoker();
    const sharedDriveUploadController = createSharedDriveUploadController();
    const showFileDropzoneError = vi.fn();
    const onRefresh = vi.fn();
    const file = new File(['content'], 'document.pdf', {type: 'application/pdf'});
    const {result} = renderHook(() => {
      return useSharedDriveFileDrop({
        conversationQualifiedId,
        fireAndForgetInvoker,
        isInRecycleBin: false,
        isUploadFilesEnabled: true,
        onRefresh,
        sharedDriveUploadController,
        showFileDropzoneError,
        translate: translateForTest,
        uploadPath,
      });
    });

    act(() => {
      return result.current([file], folderUploadPath);
    });

    expect(showFileDropzoneError).not.toHaveBeenCalled();
    expect(fireAndForgetInvoker.fireAndForget).toHaveBeenCalledTimes(1);
    const uploadAction = (fireAndForgetInvoker.fireAndForget as Mock).mock.calls[0][0];
    await uploadAction();
    expect(sharedDriveUploadController.upload).toHaveBeenCalledWith(
      [file],
      folderUploadPath,
      onRefresh,
      conversationQualifiedId,
    );
  });
});
