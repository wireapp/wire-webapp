import 'core-js/full/reflect';
import '../../../../../test/vitest/reactActTestSetup';

import '../../../util/test/mock/wireEnvMock';

import {isUndefined} from '@sindresorhus/is';
import {act, cleanup, renderHook, waitFor} from '@testing-library/react';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {useFileUploadState} from '../useFilesUploadState/useFilesUploadState';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../util/test/translateForTest';

import {useFilesUploadDropzone} from './useFilesUploadDropzone';

const conversation = {
  id: 'local-conversation-id',
  qualifiedId: {id: 'qualified-conversation-id', domain: 'example.com'},
};
const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
const wrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest, fireAndForgetInvoker}),
);

type CreateRepositoryResult = {
  uploadNodeDraft: Mock;
  cancelUpload: Mock;
  deleteNodeDraft: Mock;
};
const createRepository = (): CreateRepositoryResult => {
  return {
    uploadNodeDraft: vi.fn(),
    cancelUpload: vi.fn(),
    deleteNodeDraft: vi.fn(),
  };
};

describe('useFilesUploadDropzone', () => {
  const originalNodeEnvironment = process.env.NODE_ENV;
  const originalCreateObjectUrlDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');

  beforeEach(() => {
    useFileUploadState.getState().clearAll({conversationId: conversation.id});
    URL.createObjectURL = vi.fn(() => {
      return 'blob:preview';
    });
  });

  afterEach(() => {
    cleanup();
    process.env.NODE_ENV = originalNodeEnvironment;

    if (originalCreateObjectUrlDescriptor === undefined) {
      Reflect.deleteProperty(URL, 'createObjectURL');
    } else {
      Object.defineProperty(URL, 'createObjectURL', originalCreateObjectUrlDescriptor);
    }
  });

  it('waits for media metadata before starting an upload', async () => {
    const {promise: metadataPromise, resolve: resolveMetadata} = Promise.withResolvers<{
      image: {width: number; height: number};
    }>();
    const cellsRepository = createRepository();
    cellsRepository.uploadNodeDraft.mockResolvedValue({uuid: 'remote-id', versionId: 'version-id'});
    const buildFileMetadata = vi.fn(() => {
      return metadataPromise;
    });
    const {result} = renderHook(
      () => {
        return useFilesUploadDropzone({
          isTeam: false,
          isCellsEnabled: true,
          isDisabled: false,
          isFileDropAllowed: true,
          cellsRepository: cellsRepository as never,
          fireAndForgetInvoker,
          translate: translateForTest,
          conversation,
          buildFileMetadata,
        });
      },
      {wrapper},
    );
    const file = new File(['content'], 'image.png', {type: 'image/png'});

    let upload: Promise<void> | undefined;
    await act(async () => {
      upload = result.current.handlePastedFile(file);
      await Promise.resolve();
    });

    if (isUndefined(upload)) {
      throw new Error('The upload promise was not created');
    }
    const completedUploadPromise = upload;

    expect(buildFileMetadata).toHaveBeenCalledWith(expect.objectContaining({name: 'image.png'}));
    expect(cellsRepository.uploadNodeDraft).not.toHaveBeenCalled();

    resolveMetadata({image: {width: 640, height: 480}});
    await act(async () => {
      return await completedUploadPromise;
    });

    expect(cellsRepository.uploadNodeDraft).toHaveBeenCalledTimes(1);
    expect(useFileUploadState.getState().getFiles({conversationId: conversation.id})[0]).toMatchObject({
      image: {width: 640, height: 480},
      uploadStatus: 'success',
    });
  });

  it('adds a local preview before starting an upload and maps repository progress to percent', async () => {
    let resolveUpload: (result: {uuid: string; versionId: string}) => void = () => {
      return undefined;
    };
    const uploadPromise = new Promise<{uuid: string; versionId: string}>(resolve => {
      resolveUpload = resolve;
    });
    const cellsRepository = createRepository();
    cellsRepository.uploadNodeDraft.mockImplementation(
      async ({progressCallback}: {progressCallback: (value: number) => void}) => {
        progressCallback(0.25);
        return uploadPromise;
      },
    );
    const {result} = renderHook(
      () => {
        return useFilesUploadDropzone({
          isTeam: false,
          isCellsEnabled: true,
          isDisabled: false,
          isFileDropAllowed: true,
          cellsRepository: cellsRepository as never,
          fireAndForgetInvoker,
          translate: translateForTest,
          conversation,
        });
      },
      {wrapper},
    );
    const file = new File(['content'], 'document.txt', {type: 'text/plain'});

    let upload: Promise<void> | undefined;
    await act(async () => {
      upload = result.current.handlePastedFile(file);
    });
    if (isUndefined(upload)) {
      throw new Error('The upload promise was not created');
    }
    const completedUploadPromise = upload;
    await waitFor(() => {
      return expect(useFileUploadState.getState().getFiles({conversationId: conversation.id})).toHaveLength(1);
    });

    expect(cellsRepository.uploadNodeDraft).toHaveBeenCalledWith(
      expect.objectContaining({uuid: expect.any(String), file, path: 'qualified-conversation-id@example.com'}),
    );
    expect(cellsRepository.uploadNodeDraft).toHaveBeenCalledTimes(1);
    expect(useFileUploadState.getState().getFiles({conversationId: conversation.id})[0]).toMatchObject({
      name: 'document.txt',
      preview: 'blob:preview',
      uploadProgress: 25,
      uploadStatus: 'uploading',
    });

    resolveUpload({uuid: 'remote-id', versionId: 'version-id'});
    await act(async () => {
      return await completedUploadPromise;
    });
    expect(useFileUploadState.getState().getFiles({conversationId: conversation.id})[0]).toMatchObject({
      remoteUuid: 'remote-id',
      remoteVersionId: 'version-id',
      uploadStatus: 'success',
    });
  });

  it('uses the local conversation ID for development uploads', async () => {
    process.env.NODE_ENV = 'development';
    const cellsRepository = createRepository();
    cellsRepository.uploadNodeDraft.mockResolvedValue({uuid: 'remote-id', versionId: 'version-id'});
    const {result} = renderHook(
      () => {
        return useFilesUploadDropzone({
          isTeam: false,
          isCellsEnabled: true,
          isDisabled: false,
          isFileDropAllowed: true,
          cellsRepository: cellsRepository as never,
          fireAndForgetInvoker,
          translate: translateForTest,
          conversation,
        });
      },
      {wrapper},
    );

    await act(async () => {
      return result.current.handlePastedFile(new File(['content'], 'document.txt'));
    });

    expect(cellsRepository.uploadNodeDraft).toHaveBeenCalledWith(
      expect.objectContaining({path: expect.stringMatching(/^local-conversation-id@/)}),
    );
  });

  it('sets directory picker input attributes for folder uploads', () => {
    const {result} = renderHook(
      () => {
        return useFilesUploadDropzone({
          isTeam: false,
          isCellsEnabled: true,
          isDisabled: false,
          isFileDropAllowed: true,
          cellsRepository: createRepository() as never,
          fireAndForgetInvoker,
          translate: translateForTest,
          conversation,
        });
      },
      {wrapper},
    );

    act(() => {
      return result.current.openFolderView();
    });
    expect(result.current.getInputProps()).toEqual(
      expect.objectContaining({
        directory: '',
        webkitdirectory: '',
      }),
    );

    act(() => {
      return result.current.openAllFilesView();
    });
    expect(result.current.getInputProps()).toEqual(
      expect.not.objectContaining({
        directory: '',
        webkitdirectory: '',
      }),
    );
  });

  it('marks an upload as retryable when the repository rejects', async () => {
    const cellsRepository = createRepository();
    cellsRepository.uploadNodeDraft.mockRejectedValue(new Error('network'));
    const {result} = renderHook(
      () => {
        return useFilesUploadDropzone({
          isTeam: false,
          isCellsEnabled: true,
          isDisabled: false,
          isFileDropAllowed: true,
          cellsRepository: cellsRepository as never,
          fireAndForgetInvoker,
          translate: translateForTest,
          conversation,
        });
      },
      {wrapper},
    );

    let uploadError: unknown;
    await act(async () => {
      try {
        await result.current.handlePastedFile(new File(['content'], 'document.txt'));
      } catch (error: unknown) {
        uploadError = error;
      }
    });
    expect(uploadError).toEqual(new Error('network'));
    expect(useFileUploadState.getState().getFiles({conversationId: conversation.id})[0].uploadStatus).toBe('error');
  });

  it('does not mark an aborted upload as an error', async () => {
    const cellsRepository = createRepository();
    const abortError = Object.assign(new Error('cancelled'), {name: 'AbortError'});
    cellsRepository.uploadNodeDraft.mockRejectedValue(abortError);
    const {result} = renderHook(
      () => {
        return useFilesUploadDropzone({
          isTeam: false,
          isCellsEnabled: true,
          isDisabled: false,
          isFileDropAllowed: true,
          cellsRepository: cellsRepository as never,
          fireAndForgetInvoker,
          translate: translateForTest,
          conversation,
        });
      },
      {wrapper},
    );

    await act(async () => {
      return result.current.handlePastedFile(new File(['content'], 'document.txt'));
    });
    expect(useFileUploadState.getState().getFiles({conversationId: conversation.id})[0].uploadStatus).toBe('uploading');
  });
});
