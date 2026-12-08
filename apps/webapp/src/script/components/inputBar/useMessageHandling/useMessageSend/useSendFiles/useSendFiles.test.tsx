/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

import {act, cleanup, renderHook} from '@testing-library/react';

import {fn as fnForTest, restoreAllMocks, spyOn, type Mock} from '@vitest/spy';

import type {FileWithPreview} from '../../../../conversation/useFilesUploadState/useFilesUploadState';

import {useSendFiles} from './useSendFiles';

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'runOnlyPendingTimersAsync' | 'useRealTimers'>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

type Repository = {
  promoteNodeDraft: Mock<(...invocationArguments: [{uuid: string; versionId: string}]) => Promise<void>>;
};

function createDeferred<T>(): PromiseWithResolvers<T> {
  return Promise.withResolvers<T>();
}

const createFile = (id: string, preview = `blob:${id}`): FileWithPreview => {
  return Object.assign(new File(['content'], `${id}.png`, {type: 'image/png'}), {
    id,
    preview,
    remoteUuid: `remote-${id}`,
    remoteVersionId: `version-${id}`,
    uploadStatus: 'success' as const,
    uploadProgress: 100,
  });
};

describe('useSendFiles', () => {
  beforeEach(() => {
    testTimerApi.useFakeTimers();
  });

  afterEach(async () => {
    try {
      cleanup();
      await act(async () => {
        await testTimerApi.runOnlyPendingTimersAsync();
      });
    } finally {
      testTimerApi.useRealTimers();
      restoreAllMocks();
    }
  });

  it('promotes every draft before completing and revokes previews', async () => {
    const repository: Repository = {promoteNodeDraft: fnForTest().mockResolvedValue(undefined)};
    const revoke = spyOn(URL, 'revokeObjectURL').mockImplementation(() => {
      return undefined;
    });
    revoke.mockClear();
    const {result} = renderHook(() => {
      return useSendFiles({
        files: [createFile('one'), createFile('two')],
        cellsRepository: repository as never,
        clearAllFiles: fnForTest(),
        conversationId: 'conversation',
        sendFilesErrorMessage: 'send failed',
      });
    });

    await act(async () => {
      return result.current.sendFiles();
    });

    expect(repository.promoteNodeDraft).toHaveBeenNthCalledWith(1, {uuid: 'remote-one', versionId: 'version-one'});
    expect(repository.promoteNodeDraft).toHaveBeenNthCalledWith(2, {uuid: 'remote-two', versionId: 'version-two'});
    expect(revoke).toHaveBeenCalledWith('blob:one');
    expect(revoke).toHaveBeenCalledWith('blob:two');
    revoke.mockRestore();
  });

  it('starts all publications before completing when one finishes later', async () => {
    const firstPublication = createDeferred<void>();
    const secondPublication = createDeferred<void>();
    const repository: Repository = {
      promoteNodeDraft: fnForTest()
        .mockReturnValueOnce(firstPublication.promise)
        .mockReturnValueOnce(secondPublication.promise),
    };
    const files = [createFile('one'), createFile('two')];
    const {result} = renderHook(() => {
      return useSendFiles({
        files,
        cellsRepository: repository as never,
        clearAllFiles: fnForTest(),
        conversationId: 'conversation',
        sendFilesErrorMessage: 'send failed',
      });
    });

    let sending: Promise<void> | undefined;
    await act(async () => {
      sending = result.current.sendFiles();
      await Promise.resolve();
    });

    expect(repository.promoteNodeDraft).toHaveBeenCalledTimes(2);
    expect(result.current.isLoading).toBe(true);
    secondPublication.resolve();
    firstPublication.resolve();
    await act(async () => {
      return sending;
    });
    expect(result.current.isLoading).toBe(false);
  });

  it('does not revoke previews or cancel a promoted draft after another publication fails', async () => {
    const firstPublication = createDeferred<void>();
    const secondPublication = createDeferred<void>();
    const cancelUpload = fnForTest();
    const repository: Repository & {cancelUpload: Mock} = {
      promoteNodeDraft: fnForTest()
        .mockReturnValueOnce(firstPublication.promise)
        .mockReturnValueOnce(secondPublication.promise),
      cancelUpload,
    };
    const files = [createFile('one'), createFile('two')];
    const revoke = spyOn(URL, 'revokeObjectURL').mockImplementation(() => {
      return undefined;
    });
    revoke.mockClear();
    const {result} = renderHook(() => {
      return useSendFiles({
        files,
        cellsRepository: repository as never,
        clearAllFiles: fnForTest(),
        conversationId: 'conversation',
        sendFilesErrorMessage: 'send failed',
      });
    });

    let sending: Promise<void> | undefined;
    await act(async () => {
      sending = result.current.sendFiles();
      await Promise.resolve();
    });
    expect(repository.promoteNodeDraft).toHaveBeenCalledTimes(2);

    firstPublication.resolve();
    secondPublication.reject(new Error('second publication failed'));
    await expect(
      act(async () => {
        return sending;
      }),
    ).rejects.toThrow();

    expect(revoke).not.toHaveBeenCalled();
    expect(cancelUpload).not.toHaveBeenCalled();
    revoke.mockRestore();
  });
});
