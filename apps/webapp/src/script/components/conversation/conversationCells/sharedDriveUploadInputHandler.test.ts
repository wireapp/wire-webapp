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

import {describe, expect, it, type Mock, type MockedFunction, vi} from 'vitest';
import type {ChangeEvent} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import type {SharedDriveUploadController} from './sharedDriveUploadController';
import {handleSharedDriveUploadInput} from './sharedDriveUploadInputHandler';

const uploadPath = 'conversation-id@example.com/files';
const conversationQualifiedId = 'conversation-id@example.com';

function createEvent(files: readonly File[]): ChangeEvent<HTMLInputElement> {
  return {target: {files, value: 'selected'}} as unknown as ChangeEvent<HTMLInputElement>;
}

type CreateDependenciesResult = {
  fireAndForgetInvoker: FireAndForgetInvoker;
  sharedDriveUploadController: SharedDriveUploadController;
  onRefresh: Mock;
  onReject: Mock;
  conversationQualifiedId: string;
  isUploadFilesEnabled: boolean;
  isInRecycleBin: boolean;
  maxFileSize: number;
  isAcceptedFile: Mock<(...mockArguments: [_: File]) => boolean>;
};
function createDependencies(): CreateDependenciesResult {
  const fireAndForgetInvoker: FireAndForgetInvoker = {
    fireAndForget: vi.fn(),
    waitUntilAllSettled: vi.fn().mockResolvedValue(undefined),
  };
  const sharedDriveUploadController = {
    upload: vi.fn().mockResolvedValue(undefined),
  } as unknown as SharedDriveUploadController;
  const onRefresh = vi.fn();

  const onReject = vi.fn();

  return {
    fireAndForgetInvoker,
    sharedDriveUploadController,
    onRefresh,
    onReject,
    conversationQualifiedId,
    isUploadFilesEnabled: true,
    isInRecycleBin: false,
    maxFileSize: 100,
    isAcceptedFile: vi.fn((_: File) => {
      return true;
    }),
  };
}

function getUploadAction(fireAndForgetInvoker: FireAndForgetInvoker): () => Promise<unknown> {
  return (fireAndForgetInvoker.fireAndForget as MockedFunction<FireAndForgetInvoker['fireAndForget']>).mock.calls[0][0];
}

describe('handleSharedDriveUploadInput', () => {
  it('resets the input and dispatches selected files for upload', async () => {
    const file = new File(['content'], 'document.txt', {type: 'text/plain'});
    const dependencies = createDependencies();
    const event = createEvent([file]);

    handleSharedDriveUploadInput(event, {...dependencies, uploadPath});

    expect(event.target.value).toBe('');
    expect(dependencies.fireAndForgetInvoker.fireAndForget).toHaveBeenCalledTimes(1);
    const uploadAction = getUploadAction(dependencies.fireAndForgetInvoker);
    await uploadAction();
    expect(dependencies.sharedDriveUploadController.upload).toHaveBeenCalledWith(
      [file],
      uploadPath,
      dependencies.onRefresh,
      conversationQualifiedId,
    );
  });

  it('uploads every selected file in input order', async () => {
    const firstFile = new File(['first'], 'first.txt');
    const secondFile = new File(['second'], 'second.txt');
    const dependencies = createDependencies();

    handleSharedDriveUploadInput(createEvent([firstFile, secondFile]), {...dependencies, uploadPath});

    const uploadAction = getUploadAction(dependencies.fireAndForgetInvoker);
    await uploadAction();

    expect(dependencies.sharedDriveUploadController.upload).toHaveBeenCalledWith(
      [firstFile, secondFile],
      uploadPath,
      dependencies.onRefresh,
      conversationQualifiedId,
    );
  });

  it.each(['.DS_Store', 'Thumbs.db', 'desktop.ini'])(
    'filters filesystem metadata files before uploading selected files',
    async metadataFileName => {
      const file = new File(['content'], 'document.txt');
      const metadataFile = new File(['metadata'], metadataFileName);
      const dependencies = createDependencies();

      handleSharedDriveUploadInput(createEvent([metadataFile, file]), {...dependencies, uploadPath});

      expect(dependencies.onReject).not.toHaveBeenCalled();
      expect(dependencies.fireAndForgetInvoker.fireAndForget).toHaveBeenCalledTimes(1);
      const uploadAction = getUploadAction(dependencies.fireAndForgetInvoker);
      await uploadAction();
      expect(dependencies.sharedDriveUploadController.upload).toHaveBeenCalledWith(
        [file],
        uploadPath,
        dependencies.onRefresh,
        conversationQualifiedId,
      );
    },
  );

  it('does not dispatch when only filesystem metadata files are selected', () => {
    const dependencies = createDependencies();
    const event = createEvent([
      new File(['metadata'], '.DS_Store'),
      new File(['metadata'], 'Thumbs.db'),
      new File(['metadata'], 'desktop.ini'),
    ]);

    handleSharedDriveUploadInput(event, {...dependencies, uploadPath});

    expect(event.target.value).toBe('');
    expect(dependencies.onReject).not.toHaveBeenCalled();
    expect(dependencies.fireAndForgetInvoker.fireAndForget).not.toHaveBeenCalled();
  });

  it('rejects files starting with a dot before dispatching upload', () => {
    const dotFile = new File(['content'], '.env');
    const dependencies = createDependencies();

    handleSharedDriveUploadInput(createEvent([dotFile]), {...dependencies, uploadPath});

    expect(dependencies.onReject).toHaveBeenCalledWith({reason: 'invalidName', invalidFiles: [dotFile]});
    expect(dependencies.fireAndForgetInvoker.fireAndForget).not.toHaveBeenCalled();
  });

  it.each(['invalid/name.txt', 'invalid\\name.txt', 'invalid"name.txt'])(
    'rejects files containing forbidden characters: %s',
    fileName => {
      const invalidFile = new File(['content'], fileName);
      const dependencies = createDependencies();

      handleSharedDriveUploadInput(createEvent([invalidFile]), {...dependencies, uploadPath});

      expect(dependencies.onReject).toHaveBeenCalledWith({reason: 'invalidName', invalidFiles: [invalidFile]});
      expect(dependencies.fireAndForgetInvoker.fireAndForget).not.toHaveBeenCalled();
    },
  );

  it.each(['Reports/.hidden/document.txt', 'Reports/invalid\\name.txt', 'Reports/invalid"name.txt'])(
    'rejects invalid folder path segments before dispatching upload: %s',
    relativePath => {
      const file = new File(['content'], 'document.txt');
      Object.defineProperty(file, 'webkitRelativePath', {value: relativePath});
      const dependencies = createDependencies();

      handleSharedDriveUploadInput(createEvent([file]), {...dependencies, uploadPath});

      expect(dependencies.onReject).toHaveBeenCalledWith({reason: 'invalidName', invalidFiles: [file]});
      expect(dependencies.fireAndForgetInvoker.fireAndForget).not.toHaveBeenCalled();
    },
  );

  it('rejects invalid selected files before dispatching upload', () => {
    const validFile = new File(['valid'], 'valid.txt');
    const invalidFile = new File(['invalid'], 'invalid.exe');
    const dependencies = createDependencies();
    dependencies.isAcceptedFile.mockImplementation(file => {
      return file !== invalidFile;
    });

    handleSharedDriveUploadInput(createEvent([validFile, invalidFile]), {...dependencies, uploadPath});

    expect(dependencies.onReject).toHaveBeenCalledWith({reason: 'notAccepted', invalidFiles: [invalidFile]});
    expect(dependencies.fireAndForgetInvoker.fireAndForget).not.toHaveBeenCalled();
  });

  it('rejects oversized selected files before dispatching upload', () => {
    const validFile = new File(['valid'], 'valid.txt');
    const oversizedFile = new File(['oversized'], 'oversized.txt');
    Object.defineProperty(oversizedFile, 'size', {value: 101});
    const dependencies = createDependencies();

    handleSharedDriveUploadInput(createEvent([validFile, oversizedFile]), {...dependencies, uploadPath});

    expect(dependencies.onReject).toHaveBeenCalledWith({reason: 'tooLarge', invalidFiles: [oversizedFile]});
    expect(dependencies.fireAndForgetInvoker.fireAndForget).not.toHaveBeenCalled();
  });

  it('passes upload rejection to the fire-and-forget invoker', async () => {
    const uploadError = new Error('upload failed');
    const dependencies = createDependencies();
    (dependencies.sharedDriveUploadController.upload as Mock).mockRejectedValue(uploadError);

    handleSharedDriveUploadInput(createEvent([new File(['content'], 'document.txt')]), {...dependencies, uploadPath});

    const uploadAction = getUploadAction(dependencies.fireAndForgetInvoker);
    await expect(uploadAction()).rejects.toBe(uploadError);
  });

  it('does not dispatch when no files are selected', () => {
    const dependencies = createDependencies();
    const event = createEvent([]);

    handleSharedDriveUploadInput(event, {...dependencies, uploadPath});

    expect(event.target.value).toBe('');
    expect(dependencies.onReject).not.toHaveBeenCalled();
    expect(dependencies.fireAndForgetInvoker.fireAndForget).not.toHaveBeenCalled();
  });
});
