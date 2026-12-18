import '../../../../util/test/mock/wireEnvMock';

import '../../../../../../test/vitest/reactActTestSetup';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {act, cleanup, renderHook} from '@testing-library/react';

import {FileWithPreview, useFileUploadState} from '../../../conversation/useFilesUploadState/useFilesUploadState';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../util/test/translateForTest';

import {useFilePreview} from './useFilePreview';

const conversationId = 'local-conversation-id';
const conversation = {id: 'qualified-conversation-id', domain: 'example.com'};

const createFile = (overrides: Partial<FileWithPreview> = {}): FileWithPreview => {
  return Object.assign(new File(['content'], 'document.txt', {type: 'text/plain'}), {
    id: 'local-id',
    preview: 'blob:local-id',
    remoteUuid: 'remote-id',
    remoteVersionId: 'old-version-id',
    uploadStatus: 'success' as const,
    uploadProgress: 100,
    ...overrides,
  });
};

describe('useFilePreview', () => {
  const originalNodeEnvironment = process.env.NODE_ENV;
  let fireAndForgetInvoker: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
  let wrapper: ReturnType<typeof createRootProviderWrapperForTest>;
  let originalRevokeObjectUrlDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    wrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({translate: translateForTest, fireAndForgetInvoker}),
    );
    useFileUploadState.getState().clearAll({conversationId});
    originalRevokeObjectUrlDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(async () => {
    try {
      await act(async () => {
        await fireAndForgetInvoker.waitUntilAllSettled();
      });
    } finally {
      cleanup();
      useFileUploadState.getState().clearAll({conversationId});
      if (originalRevokeObjectUrlDescriptor !== undefined) {
        Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectUrlDescriptor);
      } else {
        Reflect.deleteProperty(URL, 'revokeObjectURL');
      }
      process.env.NODE_ENV = originalNodeEnvironment;
    }
  });

  it('exposes display metadata and marks failed uploads', () => {
    const {result} = renderHook(
      () => {
        return useFilePreview({
          file: createFile({uploadStatus: 'error'}),
          getCellsRepository: () => {
            return {} as never;
          },
          conversationId,
          conversationQualifiedId: conversation,
        });
      },
      {wrapper},
    );

    expect(result.current).toMatchObject({name: 'Upload failed: document', extension: 'txt', isError: true});
  });

  it('cancels loading uploads, revokes the preview, and removes the local preview without deleting a draft', () => {
    const cellsRepository = {cancelUpload: vi.fn(), deleteNodeDraft: vi.fn()};
    const file = createFile({uploadStatus: 'uploading'});
    useFileUploadState.getState().addFiles({conversationId, files: [file]});
    const {result} = renderHook(
      () => {
        return useFilePreview({
          file,
          getCellsRepository: () => {
            return cellsRepository as never;
          },
          conversationId,
          conversationQualifiedId: conversation,
        });
      },
      {wrapper},
    );

    act(() => {
      return result.current.handleDelete();
    });

    expect(cellsRepository.cancelUpload).toHaveBeenCalledWith('local-id');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local-id');
    expect(cellsRepository.deleteNodeDraft).not.toHaveBeenCalled();
    expect(useFileUploadState.getState().getFiles({conversationId})).toEqual([]);
  });

  it('reports a repository lookup failure when cancelling without revoking or removing the preview', async () => {
    const repositoryError = new Error('repository is unavailable');
    const getCellsRepository = vi.fn(() => {
      throw repositoryError;
    });
    const file = createFile({uploadStatus: 'uploading'});
    useFileUploadState.getState().addFiles({conversationId, files: [file]});
    const {result} = renderHook(
      () => {
        return useFilePreview({
          file,
          getCellsRepository,
          conversationId,
          conversationQualifiedId: conversation,
        });
      },
      {wrapper},
    );

    act(() => {
      return result.current.handleDelete();
    });
    await act(async () => {
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [repositoryError]);
    });

    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    expect(useFileUploadState.getState().getFiles({conversationId})).toEqual([file]);
  });

  it('revokes the preview and discards a completed remote draft', async () => {
    const cellsRepository = {cancelUpload: vi.fn(), deleteNodeDraft: vi.fn().mockResolvedValue(undefined)};
    const file = createFile();
    useFileUploadState.getState().addFiles({conversationId, files: [file]});
    const {result} = renderHook(
      () => {
        return useFilePreview({
          file,
          getCellsRepository: () => {
            return cellsRepository as never;
          },
          conversationId,
          conversationQualifiedId: conversation,
        });
      },
      {wrapper},
    );

    act(() => {
      return result.current.handleDelete();
    });
    await act(async () => {
      return await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local-id');
    expect(cellsRepository.deleteNodeDraft).toHaveBeenCalledWith({uuid: 'remote-id', versionId: 'old-version-id'});
    expect(useFileUploadState.getState().getFiles({conversationId})).toEqual([]);
  });

  it('retries a failed upload with its local resource ID and stores its new version', async () => {
    const cellsRepository = {
      uploadNodeDraft: vi.fn().mockResolvedValue({uuid: 'remote-id', versionId: 'new-version-id'}),
    };
    const file = createFile({uploadStatus: 'error', remoteUuid: 'remote-id', remoteVersionId: 'old-version-id'});
    useFileUploadState.getState().addFiles({conversationId, files: [file]});
    const {result} = renderHook(
      () => {
        return useFilePreview({
          file,
          getCellsRepository: () => {
            return cellsRepository as never;
          },
          conversationId,
          conversationQualifiedId: conversation,
        });
      },
      {wrapper},
    );

    await act(async () => {
      return result.current.handleRetry();
    });

    expect(cellsRepository.uploadNodeDraft).toHaveBeenCalledWith(
      expect.objectContaining({uuid: 'local-id', file, path: 'qualified-conversation-id@example.com'}),
    );
    expect(useFileUploadState.getState().getFiles({conversationId})[0]).toMatchObject({
      remoteUuid: 'remote-id',
      remoteVersionId: 'new-version-id',
      uploadStatus: 'success',
    });
  });

  it('uses the local conversation ID for development retries', async () => {
    process.env.NODE_ENV = 'development';
    const cellsRepository = {
      uploadNodeDraft: vi.fn().mockResolvedValue({uuid: 'remote-id', versionId: 'new-version-id'}),
    };
    const file = createFile({uploadStatus: 'error'});
    useFileUploadState.getState().addFiles({conversationId, files: [file]});
    const {result} = renderHook(
      () => {
        return useFilePreview({
          file,
          getCellsRepository: () => {
            return cellsRepository as never;
          },
          conversationId,
          conversationQualifiedId: conversation,
        });
      },
      {wrapper},
    );

    await act(async () => {
      return result.current.handleRetry();
    });

    expect(cellsRepository.uploadNodeDraft).toHaveBeenCalledWith(
      expect.objectContaining({path: expect.stringMatching(/^local-conversation-id@/)}),
    );
  });

  it('keeps a failed state when retry fails', async () => {
    const cellsRepository = {uploadNodeDraft: vi.fn().mockRejectedValue(new Error('network'))};
    const file = createFile({uploadStatus: 'error'});
    useFileUploadState.getState().addFiles({conversationId, files: [file]});
    const {result} = renderHook(
      () => {
        return useFilePreview({
          file,
          getCellsRepository: () => {
            return cellsRepository as never;
          },
          conversationId,
          conversationQualifiedId: conversation,
        });
      },
      {wrapper},
    );

    await act(async () => {
      return result.current.handleRetry();
    });

    expect(useFileUploadState.getState().getFiles({conversationId})[0].uploadStatus).toBe('error');
  });

  it('keeps a failed state when resolving the cells repository for a retry fails', async () => {
    const getCellsRepository = vi.fn(() => {
      throw new Error('repository is unavailable');
    });
    const file = createFile({uploadStatus: 'error'});
    useFileUploadState.getState().addFiles({conversationId, files: [file]});
    const {result} = renderHook(
      () => {
        return useFilePreview({
          file,
          getCellsRepository,
          conversationId,
          conversationQualifiedId: conversation,
        });
      },
      {wrapper},
    );

    await act(async () => {
      await expect(result.current.handleRetry()).resolves.toBeUndefined();
    });

    expect(getCellsRepository).toHaveBeenCalledOnce();
    expect(useFileUploadState.getState().getFiles({conversationId})[0].uploadStatus).toBe('error');
  });
});
