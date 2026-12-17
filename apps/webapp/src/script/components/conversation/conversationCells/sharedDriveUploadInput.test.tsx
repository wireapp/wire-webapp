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

import '../../../../../test/vitest/reactTestSetup';

import '@testing-library/jest-dom/vitest';
import {describe, expect, it, type Mock, vi} from 'vitest';

import {render} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import type {SharedDriveUploadController} from './sharedDriveUploadController';
import {SharedDriveUploadInput} from './sharedDriveUploadInput';

const uploadPath = 'conversation-id@example.com/files';
const conversationQualifiedId = 'conversation-id@example.com';

type CreateDependenciesResult = {
  conversationQualifiedId: string;
  fireAndForgetInvoker: FireAndForgetInvoker;
  isAcceptedFile: Mock;
  isInRecycleBin: boolean;
  isUploadFilesEnabled: boolean;
  maxFileSize: number;
  onRefresh: Mock;
  onReject: Mock;
  sharedDriveUploadController: SharedDriveUploadController;
  uploadPath: string;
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

  return {
    conversationQualifiedId,
    fireAndForgetInvoker,
    isAcceptedFile: vi.fn(() => {
      return true;
    }),
    isInRecycleBin: false,
    isUploadFilesEnabled: true,
    maxFileSize: 100,
    onRefresh,
    onReject: vi.fn(),
    sharedDriveUploadController,
    uploadPath,
  };
}

function getUploadAction(fireAndForgetInvoker: FireAndForgetInvoker): () => Promise<unknown> {
  return (fireAndForgetInvoker.fireAndForget as Mock).mock.calls[0][0];
}

describe('SharedDriveUploadInput', () => {
  it('uploads all files selected from the file picker as one batch', async () => {
    const user = userEvent.setup();
    const firstFile = new File(['first'], 'first.txt', {type: 'text/plain'});
    const secondFile = new File(['second'], 'second.txt', {type: 'text/plain'});
    const dependencies = createDependencies();
    const {container} = render(<SharedDriveUploadInput {...dependencies} selectionMode="files" />);

    const input = container.querySelector('input[type="file"]');
    expect(input).toBeInstanceOf(HTMLInputElement);

    await user.upload(input as HTMLInputElement, [firstFile, secondFile]);

    const uploadAction = getUploadAction(dependencies.fireAndForgetInvoker);
    await uploadAction();

    expect(dependencies.sharedDriveUploadController.upload).toHaveBeenCalledWith(
      [firstFile, secondFile],
      uploadPath,
      dependencies.onRefresh,
      conversationQualifiedId,
    );
  });

  it('forwards files selected from a folder with their relative paths', async () => {
    const user = userEvent.setup();
    const firstFile = new File(['first'], 'first.txt', {type: 'text/plain'});
    const secondFile = new File(['second'], 'second.txt', {type: 'text/plain'});
    Object.defineProperty(firstFile, 'webkitRelativePath', {value: 'Reports/first.txt'});
    Object.defineProperty(secondFile, 'webkitRelativePath', {value: 'Reports/Archive/second.txt'});
    const dependencies = createDependencies();
    const {container} = render(<SharedDriveUploadInput {...dependencies} selectionMode="folder" />);

    const input = container.querySelector('input[type="file"]');
    expect(input).toBeInstanceOf(HTMLInputElement);
    expect(input).toHaveAttribute('directory', '');
    expect(input).toHaveAttribute('webkitdirectory', '');

    await user.upload(input as HTMLInputElement, [firstFile, secondFile]);

    const uploadAction = getUploadAction(dependencies.fireAndForgetInvoker);
    await uploadAction();

    expect(dependencies.sharedDriveUploadController.upload).toHaveBeenCalledWith(
      [firstFile, secondFile],
      uploadPath,
      dependencies.onRefresh,
      conversationQualifiedId,
    );
  });
});
