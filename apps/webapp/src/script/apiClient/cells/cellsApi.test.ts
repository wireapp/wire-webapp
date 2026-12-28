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

import {afterEach, beforeEach, describe, expect, it, type Mock, type Mocked, vi} from 'vitest';

import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';

import {AxiosResponse} from 'axios';
import {
  NodeServiceApi,
  RestNode,
  RestNodeCollection,
  RestPublicLinkDeleteSuccess,
  RestSelection,
  RestShareLink,
  RestVersion,
  RestPerformActionResponse,
  RestBackgroundAction,
  JobsTaskStatus,
} from 'cells-sdk-ts';

import {CellsAPI} from './cellsApi';
import {CellsStorage} from './cellsStorage/cellsStorage';
import {S3Service} from './cellsStorage/s3Service';

import {AccessTokenStore} from '../auth/accessTokenStore';
import {HttpClient} from '../http/httpClient';
import {cellsConfigMock} from '../mocks/cells';
import {nodePlatform} from '../shims/node/platform';

const reportedDetachedErrors: unknown[] = [];
const fireAndForgetInvokerForTest = createFireAndForgetInvoker({
  reportError(error: unknown) {
    reportedDetachedErrors.push(error);
  },
});

describe('CellsAPI', () => {
  let cellsAPI: CellsAPI;
  let mockHttpClient: Mocked<HttpClient>;
  let mockStorage: Mocked<CellsStorage>;
  let mockNodeServiceApi: Mocked<NodeServiceApi>;
  let createCellsSdkClientForTest: Mock<(options: {readonly axiosInstance: HttpClient['client']}) => NodeServiceApi>;
  let createCellsStorageServiceForTest: Mock<
    (options: {readonly accessTokenStore: AccessTokenStore; readonly config: typeof cellsConfigMock.s3}) => CellsStorage
  >;
  let testFile: File;

  afterEach(async () => {
    await fireAndForgetInvokerForTest.waitUntilAllSettled();
    expect(reportedDetachedErrors.splice(0)).toEqual([]);
  });

  beforeEach(() => {
    vi.clearAllMocks();

    mockHttpClient = {
      config: {
        cells: cellsConfigMock,
      },
      client: {},
    } as unknown as Mocked<HttpClient>;

    mockStorage = {
      putObject: vi.fn().mockResolvedValue(undefined),
      getObject: vi.fn().mockResolvedValue({
        body: new ReadableStream<Uint8Array>(),
        contentType: 'application/zip',
      }),
    } as unknown as Mocked<CellsStorage>;

    mockNodeServiceApi = {
      createCheck: vi.fn(),
      getByUuid: vi.fn(),
      lookup: vi.fn(),
      performAction: vi.fn(),
      backgroundActionInfo: vi.fn(),
      create: vi.fn(),
      createSelection: vi.fn(),
      promoteVersion: vi.fn(),
      deleteVersion: vi.fn(),
      deletePublicLink: vi.fn(),
      createPublicLink: vi.fn(),
      nodeVersions: vi.fn(),
      getPublicLink: vi.fn(),
      updatePublicLink: vi.fn(),
      listNamespaceValues: vi.fn(),
      patchNode: vi.fn(),
    } as unknown as Mocked<NodeServiceApi>;

    createCellsSdkClientForTest = vi.fn(() => {
      return mockNodeServiceApi;
    }) as Mock<(options: {readonly axiosInstance: HttpClient['client']}) => NodeServiceApi>;
    createCellsStorageServiceForTest = vi.fn(() => {
      return mockStorage;
    }) as Mock<
      (options: {
        readonly accessTokenStore: AccessTokenStore;
        readonly config: typeof cellsConfigMock.s3;
      }) => CellsStorage
    >;

    testFile = new File([TEST_FILE_CONTENT], TEST_FILE_NAME, {type: TEST_FILE_TYPE}) as File;

    cellsAPI = new CellsAPI({
      cookie: nodePlatform.cookie,
      fireAndForgetInvoker: fireAndForgetInvokerForTest,
      accessTokenStore: {} as AccessTokenStore,
      httpClientConfig: {
        urls: {
          rest: cellsConfigMock.pydio.url + cellsConfigMock.pydio.segment,
          name: 'cells',
          ws: 'wss://cells.wire.com',
        },
        headers: {Authorization: `Bearer ${cellsConfigMock.pydio.apiKey}`},
      },
      dependencies: {
        createCellsSdkClient: createCellsSdkClientForTest,
        createCellsStorageService: createCellsStorageServiceForTest,
      },
    });
    cellsAPI.initialize({cellsConfig: cellsConfigMock, httpClient: mockHttpClient, storageService: mockStorage});
  });

  it('initializes with provided config and creates NodeServiceApi', () => {
    expect(createCellsSdkClientForTest).toHaveBeenCalledWith({axiosInstance: mockHttpClient.client});
  });

  it('creates a default S3Service if none is provided', () => {
    const accessTokenStore = {
      getAccessToken: vi.fn().mockReturnValue('test-access-token'),
    } as unknown as AccessTokenStore;
    const api = new CellsAPI({
      cookie: nodePlatform.cookie,
      fireAndForgetInvoker: fireAndForgetInvokerForTest,
      accessTokenStore,
      httpClientConfig: {
        urls: {
          rest: cellsConfigMock.pydio.url + cellsConfigMock.pydio.segment,
          name: 'cells',
          ws: 'wss://cells.wire.com',
        },
        headers: {Authorization: `Bearer ${cellsConfigMock.pydio.apiKey}`},
      },
    });
    api.initialize({cellsConfig: cellsConfigMock, httpClient: mockHttpClient});

    expect(api['storageService']).toBeInstanceOf(S3Service);
  });

  it('creates the configured storage service when storage is omitted', () => {
    const accessTokenStore = {
      getAccessToken: vi.fn().mockReturnValue('test-access-token'),
    } as unknown as AccessTokenStore;
    const api = new CellsAPI({
      cookie: nodePlatform.cookie,
      fireAndForgetInvoker: fireAndForgetInvokerForTest,
      accessTokenStore,
      httpClientConfig: {
        urls: {
          rest: cellsConfigMock.pydio.url + cellsConfigMock.pydio.segment,
          name: 'cells',
          ws: 'wss://cells.wire.com',
        },
        headers: {Authorization: `Bearer ${cellsConfigMock.pydio.apiKey}`},
      },
      dependencies: {
        createCellsSdkClient: createCellsSdkClientForTest,
        createCellsStorageService: createCellsStorageServiceForTest,
      },
    });

    api.initialize({cellsConfig: cellsConfigMock, httpClient: mockHttpClient});

    expect(createCellsStorageServiceForTest).toHaveBeenCalledTimes(1);
    expect(createCellsStorageServiceForTest).toHaveBeenCalledWith({
      accessTokenStore,
      config: cellsConfigMock.s3,
    });
    const storageServiceOptions = createCellsStorageServiceForTest.mock.calls.at(0)?.[0];
    expect(storageServiceOptions?.accessTokenStore).toBe(accessTokenStore);
    expect(storageServiceOptions?.config).toBe(cellsConfigMock.s3);
  });

  describe('uploadNodeDraft', () => {
    it('normalizes file paths and uploads with correct metadata', async () => {
      mockNodeServiceApi.createCheck.mockResolvedValueOnce(
        createMockResponse({
          Results: [
            {
              Exists: false,
            },
          ],
        }),
      );

      await cellsAPI.uploadNodeDraft({
        uuid: MOCKED_UUID,
        versionId: MOCKED_UUID,
        path: TEST_FILE_PATH,
        file: testFile,
      });

      expect(mockNodeServiceApi.createCheck).toHaveBeenCalledWith(
        {
          Inputs: [{Type: 'LEAF', Locator: {Path: TEST_FILE_PATH, Uuid: MOCKED_UUID}, VersionId: MOCKED_UUID}],
          FindAvailablePath: true,
        },
        {signal: undefined, 'axios-retry': {retries: 3}},
      );

      expect(mockStorage.putObject).toHaveBeenCalledWith({
        path: TEST_FILE_PATH,
        file: testFile,
        metadata: {
          'Draft-Mode': 'true',
          'Create-Resource-Uuid': MOCKED_UUID,
          'Create-Version-Id': MOCKED_UUID,
        },
        abortController: undefined,
      });
    });

    it('uses auto-renaming when file exists and autoRename is true', async () => {
      const nextPath = `/folder/test (1).txt`;

      mockNodeServiceApi.createCheck.mockResolvedValueOnce(
        createMockResponse({
          Results: [
            {
              Exists: true,
              NextPath: nextPath,
            },
          ],
        }),
      );

      await cellsAPI.uploadNodeDraft({
        uuid: MOCKED_UUID,
        versionId: MOCKED_UUID,
        path: TEST_FILE_PATH,
        file: testFile,
      });

      expect(mockStorage.putObject).toHaveBeenCalledWith({
        path: nextPath,
        file: testFile,
        metadata: {
          'Draft-Mode': 'true',
          'Create-Resource-Uuid': MOCKED_UUID,
          'Create-Version-Id': MOCKED_UUID,
        },
      });
    });

    it('keeps original path when autoRename is false', async () => {
      const nextPath = `/folder/test (1).txt`;

      mockNodeServiceApi.createCheck.mockResolvedValueOnce(
        createMockResponse({
          Results: [
            {
              Exists: true,
              NextPath: nextPath,
            },
          ],
        }),
      );

      await cellsAPI.uploadNodeDraft({
        uuid: MOCKED_UUID,
        versionId: MOCKED_UUID,
        path: TEST_FILE_PATH,
        file: testFile,
        autoRename: false,
      });

      expect(mockStorage.putObject).toHaveBeenCalledWith({
        path: TEST_FILE_PATH,
        file: testFile,
        metadata: {
          'Draft-Mode': 'true',
          'Create-Resource-Uuid': MOCKED_UUID,
          'Create-Version-Id': MOCKED_UUID,
        },
      });
    });

    it('propagates errors from NodeServiceApi', async () => {
      const errorMessage = 'API error';
      mockNodeServiceApi.createCheck.mockRejectedValueOnce(new Error(errorMessage));

      await expect(
        cellsAPI.uploadNodeDraft({uuid: MOCKED_UUID, versionId: MOCKED_UUID, path: TEST_FILE_PATH, file: testFile}),
      ).rejects.toThrow(errorMessage);
    });

    it('propagates errors from StorageService', async () => {
      mockNodeServiceApi.createCheck.mockResolvedValueOnce(
        createMockResponse({
          Results: [
            {
              Exists: false,
            },
          ],
        }),
      );

      const errorMessage = 'Storage error';
      mockStorage.putObject.mockRejectedValueOnce(new Error(errorMessage));

      await expect(
        cellsAPI.uploadNodeDraft({uuid: MOCKED_UUID, versionId: MOCKED_UUID, path: TEST_FILE_PATH, file: testFile}),
      ).rejects.toThrow(errorMessage);
    });

    it('handles empty file path by using root path', async () => {
      mockNodeServiceApi.createCheck.mockResolvedValueOnce(
        createMockResponse({
          Results: [
            {
              Exists: false,
            },
          ],
        }),
      );

      await cellsAPI.uploadNodeDraft({uuid: MOCKED_UUID, versionId: MOCKED_UUID, path: '', file: testFile});

      expect(mockNodeServiceApi.createCheck).toHaveBeenCalledWith(
        {
          Inputs: [{Type: 'LEAF', Locator: {Path: '', Uuid: MOCKED_UUID}, VersionId: MOCKED_UUID}],
          FindAvailablePath: true,
        },
        {signal: undefined, 'axios-retry': {retries: 3}},
      );

      expect(mockStorage.putObject).toHaveBeenCalledWith({
        path: '',
        file: testFile,
        metadata: {
          'Draft-Mode': 'true',
          'Create-Resource-Uuid': MOCKED_UUID,
          'Create-Version-Id': MOCKED_UUID,
        },
        abortController: undefined,
      });
    });
  });

  describe('uploadNode', () => {
    it('checks file creation with the abort signal', async () => {
      const abortController = new AbortController();
      const response = {
        Results: [
          {
            Exists: false,
          },
        ],
      };
      mockNodeServiceApi.createCheck.mockResolvedValueOnce(createMockResponse(response));

      const result = await cellsAPI.uploadNode({
        uuid: MOCKED_UUID,
        versionId: MOCKED_UUID,
        path: TEST_FILE_PATH,
        file: testFile,
        abortController,
      });

      expect(mockNodeServiceApi.createCheck).toHaveBeenCalledWith(
        {
          Inputs: [{Type: 'LEAF', Locator: {Path: TEST_FILE_PATH, Uuid: MOCKED_UUID}, VersionId: MOCKED_UUID}],
          FindAvailablePath: true,
        },
        {signal: abortController.signal, 'axios-retry': {retries: 3}},
      );
      expect(result).toBe(response);
    });

    it('auto-renames existing files before uploading to storage', async () => {
      const nextPath = `${TEST_FOLDER_PATH}/test (1).txt`;
      mockNodeServiceApi.createCheck.mockResolvedValueOnce(
        createMockResponse({
          Results: [
            {
              Exists: true,
              NextPath: nextPath,
            },
          ],
        }),
      );

      await cellsAPI.uploadNode({
        uuid: MOCKED_UUID,
        versionId: MOCKED_UUID,
        path: TEST_FILE_PATH,
        file: testFile,
      });

      expect(mockStorage.putObject).toHaveBeenCalledWith(
        expect.objectContaining({
          path: nextPath,
        }),
      );
    });

    it('uploads the file to storage with progress and abort options', async () => {
      const abortController = new AbortController();
      const progressCallback = vi.fn();
      mockNodeServiceApi.createCheck.mockResolvedValueOnce(
        createMockResponse({
          Results: [
            {
              Exists: false,
            },
          ],
        }),
      );

      await cellsAPI.uploadNode({
        uuid: MOCKED_UUID,
        versionId: MOCKED_UUID,
        path: TEST_FILE_PATH,
        file: testFile,
        progressCallback,
        abortController,
      });

      expect(mockStorage.putObject).toHaveBeenCalledWith({
        path: TEST_FILE_PATH,
        file: testFile,
        progressCallback,
        abortController,
      });
    });

    it('keeps the original storage path when autoRename is false', async () => {
      mockNodeServiceApi.createCheck.mockResolvedValueOnce(
        createMockResponse({
          Results: [
            {
              Exists: true,
              NextPath: `${TEST_FOLDER_PATH}/test (1).txt`,
            },
          ],
        }),
      );

      await cellsAPI.uploadNode({
        uuid: MOCKED_UUID,
        versionId: MOCKED_UUID,
        path: TEST_FILE_PATH,
        file: testFile,
        autoRename: false,
      });

      expect(mockStorage.putObject).toHaveBeenCalledWith({
        path: TEST_FILE_PATH,
        file: testFile,
        progressCallback: undefined,
        abortController: undefined,
      });
    });
  });

  describe('checkNodeCreation', () => {
    it('disables infinite network retries while checking a destination', async () => {
      mockNodeServiceApi.createCheck.mockResolvedValueOnce(createMockResponse({Results: [{Exists: false}]}));

      await cellsAPI.checkNodeCreation({
        path: TEST_FILE_PATH,
        uuid: MOCKED_UUID,
        versionId: MOCKED_UUID,
        type: 'LEAF',
      });

      expect(mockNodeServiceApi.createCheck).toHaveBeenCalledWith(
        {
          Inputs: [{Type: 'LEAF', Locator: {Path: TEST_FILE_PATH, Uuid: MOCKED_UUID}, VersionId: MOCKED_UUID}],
          FindAvailablePath: false,
        },
        {'axios-retry': {retries: 3}},
      );
    });
  });

  describe('getNode', () => {
    it('retrieves a file by ID', async () => {
      const fileId = 'file-uuid';
      const mockNode: Partial<RestNode> = {
        Path: TEST_FILE_PATH,
        Uuid: fileId,
      };

      mockNodeServiceApi.getByUuid.mockResolvedValueOnce(createMockResponse(mockNode as RestNode));

      const result = await cellsAPI.getNode({id: fileId});

      expect(mockNodeServiceApi.getByUuid).toHaveBeenCalledWith(fileId, undefined);
      expect(result).toEqual(mockNode);
    });

    it('propagates errors when file retrieval fails', async () => {
      const fileId = 'file-uuid';
      const errorMessage = 'File not found';

      mockNodeServiceApi.getByUuid.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.getNode({id: fileId})).rejects.toThrow(errorMessage);
    });

    it('handles empty ID', async () => {
      const emptyId = '';

      await expect(cellsAPI.getNode({id: emptyId})).rejects.toThrow();
    });
  });

  describe('getAllNodes', () => {
    it('retrieves all files with the correct parameters', async () => {
      const mockCollection: Partial<RestNodeCollection> = {
        Nodes: [
          {Path: '/file1.txt', Uuid: 'uuid1'},
          {Path: '/file2.txt', Uuid: 'uuid2'},
        ],
      };

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockCollection as RestNodeCollection));

      const result = await cellsAPI.getAllNodes({path: TEST_FILE_PATH});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: TEST_FILE_PATH}},
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
        Filters: {
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
        },
      });
      expect(result).toEqual(mockCollection);
    });

    it('retrieves deleted files when deleted is true', async () => {
      const mockCollection: Partial<RestNodeCollection> = {
        Nodes: [
          {Path: '/deleted1.txt', Uuid: 'uuid1'},
          {Path: '/deleted2.txt', Uuid: 'uuid2'},
        ],
      };

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockCollection as RestNodeCollection));

      const result = await cellsAPI.getAllNodes({path: TEST_FILE_PATH, deleted: true});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: TEST_FILE_PATH}},
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
        Filters: {
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Only',
          },
        },
      });
      expect(result).toEqual(mockCollection);
    });

    it('uses default values when limit and offset are not provided', async () => {
      const mockCollection: Partial<RestNodeCollection> = {
        Nodes: [
          {Path: '/file1.txt', Uuid: 'uuid1'},
          {Path: '/file2.txt', Uuid: 'uuid2'},
        ],
      };

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockCollection as RestNodeCollection));

      const result = await cellsAPI.getAllNodes({path: TEST_FILE_PATH});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: TEST_FILE_PATH}},
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
        Filters: {
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
        },
      });
      expect(result).toEqual(mockCollection);
    });

    it('respects custom limit and offset parameters', async () => {
      const mockCollection: Partial<RestNodeCollection> = {
        Nodes: [
          {Path: '/file1.txt', Uuid: 'uuid1'},
          {Path: '/file2.txt', Uuid: 'uuid2'},
        ],
      };

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockCollection as RestNodeCollection));

      const result = await cellsAPI.getAllNodes({
        path: TEST_FILE_PATH,
        limit: 5,
        offset: 10,
      });

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: TEST_FILE_PATH}},
        Flags: ['WithPreSignedURLs'],
        Limit: '5',
        Offset: '10',
        Filters: {
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
        },
      });
      expect(result).toEqual(mockCollection);
    });

    it('respects custom sorting parameters', async () => {
      const mockCollection: Partial<RestNodeCollection> = {
        Nodes: [
          {Path: '/file1.txt', Uuid: 'uuid1'},
          {Path: '/file2.txt', Uuid: 'uuid2'},
        ],
      };

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockCollection as RestNodeCollection));

      const result = await cellsAPI.getAllNodes({
        path: TEST_FILE_PATH,
        sortBy: 'name',
        sortDirection: 'asc',
      });

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: TEST_FILE_PATH}},
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
        SortField: 'name',
        SortDirDesc: false,
        Filters: {
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
        },
      });
      expect(result).toEqual(mockCollection);
    });

    it('handles descending sort direction', async () => {
      const mockCollection: Partial<RestNodeCollection> = {
        Nodes: [
          {Path: '/file1.txt', Uuid: 'uuid1'},
          {Path: '/file2.txt', Uuid: 'uuid2'},
        ],
      };

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockCollection as RestNodeCollection));

      const result = await cellsAPI.getAllNodes({
        path: TEST_FILE_PATH,
        sortBy: 'size',
        sortDirection: 'desc',
      });

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: TEST_FILE_PATH}},
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
        SortField: 'size',
        SortDirDesc: true,
        Filters: {
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
        },
      });
      expect(result).toEqual(mockCollection);
    });

    it('filters by type when provided', async () => {
      const mockCollection: Partial<RestNodeCollection> = {
        Nodes: [{Path: '/file1.txt', Uuid: 'uuid1', Type: 'LEAF'}],
      };

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockCollection as RestNodeCollection));

      const result = await cellsAPI.getAllNodes({
        path: TEST_FILE_PATH,
        type: 'LEAF',
      });

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: TEST_FILE_PATH}},
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
        Filters: {
          Type: 'LEAF',
          Status: {
            Deleted: 'Not',
          },
        },
      });
      expect(result).toEqual(mockCollection);
    });

    it('propagates errors when lookup fails', async () => {
      const errorMessage = 'Lookup failed';

      mockNodeServiceApi.lookup.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.getAllNodes({path: TEST_FILE_PATH})).rejects.toThrow(errorMessage);
    });

    it('returns empty collection when no files exist', async () => {
      const emptyCollection: Partial<RestNodeCollection> = {
        Nodes: [],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(emptyCollection as RestNodeCollection));

      const result = await cellsAPI.getAllNodes({path: TEST_FILE_PATH});
      expect(result).toEqual(emptyCollection);
    });
  });

  describe('deleteNode', () => {
    it('deletes a file with the correct uuid', async () => {
      const uuid = 'file-uuid';

      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse({}));

      await cellsAPI.deleteNode({uuid});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith('delete', {
        Nodes: [{Uuid: uuid}],
        DeleteOptions: {PermanentDelete: false},
      });
    });

    it('deletes a file permanently when permanently is true', async () => {
      const uuid = 'file-uuid';

      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse({}));

      await cellsAPI.deleteNode({uuid, permanently: true});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith('delete', {
        Nodes: [{Uuid: uuid}],
        DeleteOptions: {PermanentDelete: true},
      });
    });

    it('propagates errors when deletion fails', async () => {
      const uuid = 'file-uuid';
      const errorMessage = 'Delete failed';

      mockNodeServiceApi.performAction.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.deleteNode({uuid})).rejects.toThrow(errorMessage);
    });

    it('handles attempts to delete with invalid uuid', async () => {
      const invalidUuid = '';
      const errorMessage = 'Invalid UUID';

      mockNodeServiceApi.performAction.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.deleteNode({uuid: invalidUuid})).rejects.toThrow(errorMessage);
    });

    it('restores a file with the correct uuid', async () => {
      const uuid = 'file-uuid';
      const mockResponse: RestPerformActionResponse = {
        Nodes: [
          {
            Path: '/restored/file.txt',
            Uuid: uuid,
          },
        ],
      } as RestPerformActionResponse;

      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.restoreNode({uuid});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith('restore', {
        Nodes: [{Uuid: uuid}],
      });
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when restore operation fails', async () => {
      const uuid = 'file-uuid';
      const errorMessage = 'Restore failed';

      mockNodeServiceApi.performAction.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.restoreNode({uuid})).rejects.toThrow(errorMessage);
    });

    it('handles empty UUID', async () => {
      const emptyUuid = '';
      const errorMessage = 'Invalid UUID';

      mockNodeServiceApi.performAction.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.restoreNode({uuid: emptyUuid})).rejects.toThrow(errorMessage);
    });

    it('handles restore of non-existent file', async () => {
      const uuid = 'non-existent-uuid';
      const errorMessage = 'File not found';

      mockNodeServiceApi.performAction.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.restoreNode({uuid})).rejects.toThrow(errorMessage);
    });
  });

  describe.each([
    {method: 'deleteNodes' as const, action: 'delete'},
    {method: 'restoreNodes' as const, action: 'restore'},
  ])('$method', ({method, action}) => {
    it('submits file and folder UUIDs in one request and preserves all background jobs', async () => {
      const response: RestPerformActionResponse = {
        Status: 'Background',
        BackgroundActions: [
          {JobUuid: 'first-job', Name: action},
          {JobUuid: 'second-job', Name: action},
        ],
      };
      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse(response));

      const result = await cellsAPI[method]({uuids: ['file-uuid', 'folder-uuid']});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledTimes(1);
      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith(
        action,
        expect.objectContaining({Nodes: [{Uuid: 'file-uuid'}, {Uuid: 'folder-uuid'}]}),
        undefined,
        {'axios-retry': {retries: 0}},
      );
      expect(result).toBe(response);
    });

    it('returns an immediate result without inventing background jobs', async () => {
      const response: RestPerformActionResponse = {Status: 'Performed'};
      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse(response));

      await expect(cellsAPI[method]({uuids: ['file-uuid']})).resolves.toBe(response);
    });

    it('drops blank targets and preserves the original non-blank UUIDs', async () => {
      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse({Status: 'Performed'}));

      await cellsAPI[method]({uuids: ['file-uuid', '  ', 'folder-uuid', '\t']});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith(
        action,
        expect.objectContaining({Nodes: [{Uuid: 'file-uuid'}, {Uuid: 'folder-uuid'}]}),
        undefined,
        {'axios-retry': {retries: 0}},
      );
    });

    it.each([{uuids: []}, {uuids: ['']}, {uuids: [' ', '\t']}])(
      'rejects when no non-blank targets remain: $uuids',
      async ({uuids}) => {
        await expect(cellsAPI[method]({uuids})).rejects.toThrow('At least one non-empty node UUID is required');

        expect(mockNodeServiceApi.performAction).not.toHaveBeenCalled();
      },
    );

    it('rejects calls before initialization without sending a request', async () => {
      const uninitializedAPI = new CellsAPI({
        cookie: nodePlatform.cookie,
        fireAndForgetInvoker: fireAndForgetInvokerForTest,
        accessTokenStore: {} as AccessTokenStore,
        httpClientConfig: {} as never,
      });

      await expect(uninitializedAPI[method]({uuids: ['file-uuid']})).rejects.toThrow('CellsAPI is not initialized');

      expect(mockNodeServiceApi.performAction).not.toHaveBeenCalled();
    });

    it('submits duplicate targets only once', async () => {
      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse({Status: 'Performed'}));

      await cellsAPI[method]({uuids: ['file-uuid', 'file-uuid']});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith(
        action,
        expect.objectContaining({Nodes: [{Uuid: 'file-uuid'}]}),
        undefined,
        {'axios-retry': {retries: 0}},
      );
    });

    it('propagates request failures without resubmitting the action', async () => {
      const error = new Error('Action failed');
      mockNodeServiceApi.performAction.mockRejectedValueOnce(error);

      await expect(cellsAPI[method]({uuids: ['file-uuid', 'folder-uuid']})).rejects.toBe(error);

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledTimes(1);
    });
  });

  describe('batch delete options', () => {
    it('defaults to recycling rather than permanent deletion', async () => {
      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse({}));

      await cellsAPI.deleteNodes({uuids: ['file-uuid', 'folder-uuid']});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith(
        'delete',
        {Nodes: [{Uuid: 'file-uuid'}, {Uuid: 'folder-uuid'}], DeleteOptions: {PermanentDelete: false}},
        undefined,
        {'axios-retry': {retries: 0}},
      );
    });

    it('sends permanent deletion only when explicitly requested', async () => {
      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse({}));

      await cellsAPI.deleteNodes({uuids: ['file-uuid', 'folder-uuid'], permanently: true});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith(
        'delete',
        {Nodes: [{Uuid: 'file-uuid'}, {Uuid: 'folder-uuid'}], DeleteOptions: {PermanentDelete: true}},
        undefined,
        {'axios-retry': {retries: 0}},
      );
    });
  });

  describe('moveNode', () => {
    it('moves a file to the target path', async () => {
      const currentPath = '/current/file.txt';
      const targetPath = '/new-location/file.txt';
      const mockResponse: RestPerformActionResponse = {
        Nodes: [
          {
            Path: targetPath,
          },
        ],
      } as RestPerformActionResponse;

      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.moveNode({currentPath, targetPath});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith('move', {
        Nodes: [{Path: currentPath}],
        CopyMoveOptions: {TargetIsParent: true, TargetPath: targetPath},
        AwaitStatus: 'Finished',
        AwaitTimeout: '5000ms',
      });
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when move operation fails', async () => {
      const currentPath = '/current/file.txt';
      const targetPath = '/new-location/file.txt';
      const errorMessage = 'Move operation failed';

      mockNodeServiceApi.performAction.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.moveNode({currentPath, targetPath})).rejects.toThrow(errorMessage);
    });

    it('handles empty current path', async () => {
      const emptyCurrentPath = '';
      const targetPath = '/new-location/file.txt';
      const errorMessage = 'Invalid path';

      mockNodeServiceApi.performAction.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.moveNode({currentPath: emptyCurrentPath, targetPath})).rejects.toThrow(errorMessage);
    });

    it('handles empty target path', async () => {
      const currentPath = '/current/file.txt';
      const emptyTargetPath = '';
      const mockResponse: RestPerformActionResponse = {
        Nodes: [
          {
            Path: emptyTargetPath,
          },
        ],
      } as RestPerformActionResponse;

      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.moveNode({currentPath, targetPath: emptyTargetPath});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith('move', {
        Nodes: [{Path: currentPath}],
        CopyMoveOptions: {TargetIsParent: true, TargetPath: emptyTargetPath},
        AwaitStatus: 'Finished',
        AwaitTimeout: '5000ms',
      });
      expect(result).toEqual(mockResponse);
    });

    it('handles move to root directory', async () => {
      const currentPath = '/current/file.txt';
      const rootPath = '/';
      const mockResponse: RestPerformActionResponse = {
        Nodes: [
          {
            Path: rootPath,
          },
        ],
      } as RestPerformActionResponse;

      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.moveNode({currentPath, targetPath: rootPath});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith('move', {
        Nodes: [{Path: currentPath}],
        CopyMoveOptions: {TargetIsParent: true, TargetPath: rootPath},
        AwaitStatus: 'Finished',
        AwaitTimeout: '5000ms',
      });
      expect(result).toEqual(mockResponse);
    });
  });

  describe('getBackgroundActionInfo', () => {
    it.each(['move', 'delete', 'restore'] as const)('retrieves status for a background %s action', async name => {
      const response: RestBackgroundAction = {
        JobUuid: 'action-job',
        Name: name,
        Status: JobsTaskStatus.Finished,
      };
      mockNodeServiceApi.backgroundActionInfo.mockResolvedValueOnce(createMockResponse(response));

      await expect(cellsAPI.getBackgroundActionInfo({name, jobUuid: 'action-job'})).resolves.toBe(response);
      expect(mockNodeServiceApi.backgroundActionInfo).toHaveBeenCalledWith(name, 'action-job');
    });

    it('propagates status lookup errors', async () => {
      const error = new Error('Status lookup failed');
      mockNodeServiceApi.backgroundActionInfo.mockRejectedValueOnce(error);

      await expect(cellsAPI.getBackgroundActionInfo({name: 'move', jobUuid: 'move-job'})).rejects.toBe(error);
    });
  });

  describe('downloadSelectionArchive', () => {
    const paths = ['workspace/files/document.txt', 'workspace/files/folder'];
    const archiveParentPath = 'workspace/files';

    it.each([
      {paths, archiveParentPath},
      {paths: ['team-a/reports/file.txt', 'team-b/reports/file.txt'], archiveParentPath: 'team-a'},
      {paths: ['team-a/reports/file.txt', 'team-b/reports/file.txt'], archiveParentPath: 'team-b'},
    ])('creates one selection and streams one ZIP under $archiveParentPath', async ({paths, archiveParentPath}) => {
      const response: RestSelection = {Uuid: 'selection-id', Nodes: []};
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
          controller.close();
        },
      });
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse(response));
      mockStorage.getObject.mockResolvedValueOnce({body, contentType: 'application/zip'});

      const validatedStream = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
      expect(validatedStream).not.toBe(body);
      expect(Array.from(new Uint8Array(await new Response(validatedStream).arrayBuffer()))).toEqual([
        0x50, 0x4b, 0x03, 0x04,
      ]);

      expect(mockNodeServiceApi.createSelection).toHaveBeenCalledTimes(1);
      expect(mockNodeServiceApi.createSelection).toHaveBeenCalledWith(
        {
          Nodes: paths.map(Path => {
            return {Path};
          }),
        },
        {'axios-retry': {retries: 0}},
      );
      expect(mockStorage.getObject).toHaveBeenCalledTimes(1);
      expect(mockStorage.getObject).toHaveBeenCalledWith({path: `${archiveParentPath}/selection-id-selection.zip`});
    });

    it('validates and streams ZIP bytes in bounded reads from storage', async () => {
      const chunkSize = 256 * 1024;
      const archive = new Uint8Array(2 * chunkSize);
      archive.set([0x50, 0x4b, 0x03, 0x04]);
      archive[archive.length - 1] = 42;
      let offset = 0;
      const body = new ReadableStream({
        type: 'bytes',
        pull(controller) {
          const request = controller.byobRequest;
          if (!request?.view) {
            throw new Error('Expected a bounded byte read');
          }

          const view = new Uint8Array(request.view.buffer, request.view.byteOffset, request.view.byteLength);
          const bytes = archive.subarray(offset, offset + view.byteLength);
          view.set(bytes);
          request.respond(bytes.length);
          offset += bytes.length;
          if (offset === archive.length) {
            controller.close();
          }
        },
      });
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
      mockStorage.getObject.mockResolvedValueOnce({body, contentType: 'application/zip'});

      const stream = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
      const reader = stream.getReader({mode: 'byob'});

      expect(offset).toBe(0);
      const first = await reader.read(new Uint8Array(chunkSize));
      expect(first.value).toEqual(archive.subarray(0, chunkSize));
      expect(offset).toBe(chunkSize);
      const second = await reader.read(new Uint8Array(chunkSize));
      expect(second.value).toEqual(archive.subarray(chunkSize));
      await expect(reader.read(new Uint8Array(chunkSize))).resolves.toMatchObject({done: true});
      expect(body.locked).toBe(false);
    });

    it('preserves ZIP chunks that share a buffer when storage provides a default reader', async () => {
      const archive = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 42]);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(archive.subarray(0, 2));
          controller.enqueue(archive.subarray(2));
          controller.close();
        },
      });
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
      mockStorage.getObject.mockResolvedValueOnce({body, contentType: 'application/zip'});

      const stream = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
      const bytes = new Uint8Array(await new Response(stream).arrayBuffer());

      expect(bytes).toEqual(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 42]));
      expect(archive.byteLength).toBe(5);
    });

    it('normalizes selected paths and the archive parent to NFC without changing the input', async () => {
      const selectedPaths = ['workspace/cafe\u0301/document.txt'];
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));

      await cellsAPI.downloadSelectionArchive({paths: selectedPaths, archiveParentPath: 'workspace/cafe\u0301///'});

      expect(mockNodeServiceApi.createSelection).toHaveBeenCalledWith(
        {Nodes: [{Path: 'workspace/caf\u00e9/document.txt'}]},
        {'axios-retry': {retries: 0}},
      );
      expect(mockStorage.getObject).toHaveBeenCalledWith({path: 'workspace/caf\u00e9/selection-id-selection.zip'});
      expect(selectedPaths).toEqual(['workspace/cafe\u0301/document.txt']);
    });

    it.each([undefined, '', '   '])(
      'rejects and cancels an archive with missing content type %p',
      async contentType => {
        const cancel = vi.fn();
        mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
        mockStorage.getObject.mockResolvedValueOnce({body: new ReadableStream<Uint8Array>({cancel}), contentType});

        await expect(cellsAPI.downloadSelectionArchive({paths, archiveParentPath})).rejects.toThrow(
          'Cells returned an archive without a ZIP content type',
        );

        expect(cancel).toHaveBeenCalledTimes(1);
      },
    );

    it.each([
      'application/zip',
      'application/x-zip-compressed',
      'application/octet-stream',
      ' Application/ZIP; charset=binary ',
    ])('preserves the stream for supported content type %s', async contentType => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([0x50, 0x4b, 0x05, 0x06]));
          controller.close();
        },
      });
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
      mockStorage.getObject.mockResolvedValueOnce({body, contentType});

      const validatedStream = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
      expect(validatedStream).not.toBe(body);
      expect(body.locked).toBe(true);
      expect(Array.from(new Uint8Array(await new Response(validatedStream).arrayBuffer()))).toEqual([
        0x50, 0x4b, 0x05, 0x06,
      ]);
      expect(body.locked).toBe(false);
    });

    it.each([0x03, 0x05])('accepts a local-file or empty ZIP prefix split at every byte (%s)', async thirdByte => {
      for (const split of [1, 2, 3]) {
        const signature = new Uint8Array([0x50, 0x4b, thirdByte, thirdByte === 0x03 ? 0x04 : 0x06]);
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(signature.slice(0, split));
            controller.enqueue(signature.slice(split));
            controller.close();
          },
        });
        mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
        mockStorage.getObject.mockResolvedValueOnce({body, contentType: 'application/zip'});

        const validated = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
        expect(Array.from(new Uint8Array(await new Response(validated).arrayBuffer()))).toEqual(Array.from(signature));
      }
    });

    it('preserves split ZIP signatures, skips empty chunks, and reads only on demand', async () => {
      let pulls = 0;
      const body = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            pulls += 1;
            if (pulls === 1) {
              controller.enqueue(new Uint8Array());
              controller.enqueue(new Uint8Array([0x50]));
              return;
            }
            if (pulls === 2) {
              controller.enqueue(new Uint8Array([0x4b, 0x03]));
              return;
            }
            controller.enqueue(new Uint8Array([0x04, 0x09]));
            controller.close();
          },
        },
        {highWaterMark: 0},
      );
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
      mockStorage.getObject.mockResolvedValueOnce({body, contentType: 'application/octet-stream'});

      const validated = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
      expect(pulls).toBe(0);
      const reader = validated.getReader();
      expect(Array.from((await reader.read()).value ?? [])).toEqual([0x50]);
      expect(Array.from((await reader.read()).value ?? [])).toEqual([0x4b, 0x03]);
      expect(Array.from((await reader.read()).value ?? [])).toEqual([0x04, 0x09]);
      expect((await reader.read()).done).toBe(true);
      expect(body.locked).toBe(false);
      expect(pulls).toBe(3);
    });

    it.each(['application/zip', 'application/x-zip-compressed', 'application/octet-stream'])(
      'rejects and cancels invalid bytes for %s',
      async contentType => {
        const cancel = vi.fn();
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array([0x00, 0x01, 0x02, 0x03]));
          },
          cancel,
        });
        mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
        mockStorage.getObject.mockResolvedValueOnce({body, contentType});

        const validated = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
        await expect(new Response(validated).arrayBuffer()).rejects.toThrow('invalid ZIP archive signature');
        expect(cancel).toHaveBeenCalledTimes(1);
        expect(body.locked).toBe(false);
      },
    );

    it.each([0, 1, 2, 3])('rejects a truncated ZIP prefix of %i bytes', async length => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([0x50, 0x4b, 0x03, 0x04].slice(0, length)));
          controller.close();
        },
      });
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
      mockStorage.getObject.mockResolvedValueOnce({body, contentType: 'application/zip'});

      const validated = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
      await expect(new Response(validated).arrayBuffer()).rejects.toThrow('invalid ZIP archive signature');
      expect(body.locked).toBe(false);
    });

    it('replays split signature chunks before requesting more payload', async () => {
      let pulls = 0;
      const body = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            pulls += 1;
            if (pulls === 1) {
              controller.enqueue(new Uint8Array([0x50, 0x4b]));
              return;
            }
            if (pulls === 2) {
              controller.enqueue(new Uint8Array([0x03, 0x04, 0xab]));
              return;
            }
            controller.enqueue(new Uint8Array([0xaa]));
            controller.close();
          },
        },
        {highWaterMark: 0},
      );
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
      mockStorage.getObject.mockResolvedValueOnce({body, contentType: 'application/zip'});

      const validated = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
      expect(pulls).toBe(0);
      const reader = validated.getReader();
      expect(Array.from((await reader.read()).value ?? [])).toEqual([0x50, 0x4b]);
      expect(pulls).toBe(2);
      expect(Array.from((await reader.read()).value ?? [])).toEqual([0x03, 0x04, 0xab]);
      expect(pulls).toBe(2);
      expect(Array.from((await reader.read()).value ?? [])).toEqual([0xaa]);
      expect(pulls).toBe(3);
      await expect(reader.read()).resolves.toMatchObject({done: true});
      expect(body.locked).toBe(false);
    });

    it.each(['before', 'after'])('preserves source read errors %s validation and unlocks the stream', async timing => {
      const error = new Error(`source failed ${timing} signature`);
      const body = new ReadableStream<Uint8Array>(
        {
          start(controller) {
            if (timing === 'before') {
              controller.error(error);
            }
          },
          pull(controller) {
            if (timing === 'after') {
              controller.enqueue(new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
              timing = 'error';
              return;
            }
            controller.error(error);
          },
        },
        {highWaterMark: 0},
      );
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
      mockStorage.getObject.mockResolvedValueOnce({body, contentType: 'application/zip'});

      const validated = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
      const reader = validated.getReader();
      if (timing === 'after') {
        await expect(reader.read()).resolves.toMatchObject({value: expect.any(Uint8Array), done: false});
      }
      await expect(reader.read()).rejects.toBe(error);
      expect(body.locked).toBe(false);
    });

    it('forwards downstream cancellation reasons to the source stream', async () => {
      const reason = new Error('consumer stopped');
      const cancel = vi.fn();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
        },
        cancel,
      });
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
      mockStorage.getObject.mockResolvedValueOnce({body, contentType: 'application/zip'});

      const validated = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
      const reader = validated.getReader();
      await reader.read();
      await reader.cancel(reason);
      expect(cancel).toHaveBeenCalledWith(reason);
      expect(body.locked).toBe(false);
    });

    it('forwards cancellation while a source prefix read is pending', async () => {
      let resolvePull: (() => void) | undefined;
      let signalPull: (() => void) | undefined;
      const pullStarted = new Promise<void>(resolve => {
        signalPull = resolve;
      });
      const body = new ReadableStream<Uint8Array>(
        {
          pull() {
            signalPull?.();
            return new Promise<void>(resolve => {
              resolvePull = resolve;
            });
          },
          cancel() {
            resolvePull?.();
          },
        },
        {highWaterMark: 0},
      );
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
      mockStorage.getObject.mockResolvedValueOnce({body, contentType: 'application/zip'});

      const validated = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
      const reader = validated.getReader();
      const pendingRead = reader.read();
      await pullStarted;
      await reader.cancel('cancel pending signature');
      await pendingRead;
      expect(body.locked).toBe(false);
    });

    it('releases the source lock when consumer cancellation fails', async () => {
      const error = new Error('source cancel failed');
      const body = new ReadableStream<Uint8Array>({
        cancel() {
          return Promise.reject(error);
        },
      });
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
      mockStorage.getObject.mockResolvedValueOnce({body, contentType: 'application/zip'});

      const validated = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
      await expect(validated.cancel()).rejects.toBe(error);
      expect(body.locked).toBe(false);
    });

    it('does not mask invalid-signature errors when source cancellation fails', async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([0, 1, 2, 3]));
        },
        cancel() {
          return Promise.reject(new Error('cancel failed'));
        },
      });
      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: 'selection-id', Nodes: []}));
      mockStorage.getObject.mockResolvedValueOnce({body, contentType: 'application/zip'});

      const validated = await cellsAPI.downloadSelectionArchive({paths, archiveParentPath});
      await expect(new Response(validated).arrayBuffer()).rejects.toThrow('invalid ZIP archive signature');
      expect(body.locked).toBe(false);
    });

    it('does not create or download an archive for an empty selection', async () => {
      await expect(cellsAPI.downloadSelectionArchive({paths: [], archiveParentPath})).rejects.toThrow(
        'At least one non-empty node path is required',
      );

      expect(mockNodeServiceApi.createSelection).not.toHaveBeenCalled();
      expect(mockStorage.getObject).not.toHaveBeenCalled();
    });

    it('does not download when selection creation fails or returns no UUID', async () => {
      const error = new Error('Selection request failed');
      mockNodeServiceApi.createSelection.mockRejectedValueOnce(error);
      await expect(cellsAPI.downloadSelectionArchive({paths, archiveParentPath})).rejects.toBe(error);
      expect(mockStorage.getObject).not.toHaveBeenCalled();

      mockNodeServiceApi.createSelection.mockResolvedValueOnce(createMockResponse({Uuid: '', Nodes: []}));
      await expect(cellsAPI.downloadSelectionArchive({paths, archiveParentPath})).rejects.toThrow(
        'Cells did not return a selection UUID',
      );
      expect(mockStorage.getObject).not.toHaveBeenCalled();
    });

    it('rejects non-ZIP error payloads and propagates transfer failures', async () => {
      mockNodeServiceApi.createSelection.mockResolvedValue(createMockResponse({Uuid: 'selection-id', Nodes: []}));
      const cancel = vi.fn();
      mockStorage.getObject.mockResolvedValueOnce({
        body: new ReadableStream<Uint8Array>({cancel}),
        contentType: 'application/xml',
      });
      await expect(cellsAPI.downloadSelectionArchive({paths, archiveParentPath})).rejects.toThrow(
        'Cells returned an unexpected archive content type',
      );
      expect(cancel).toHaveBeenCalledTimes(1);

      const error = new Error('Archive GET failed');
      mockStorage.getObject.mockRejectedValueOnce(error);
      await expect(cellsAPI.downloadSelectionArchive({paths, archiveParentPath})).rejects.toBe(error);
    });
  });

  describe('moveNodes', () => {
    it('moves all paths in one action and returns the Cells result', async () => {
      const currentPaths = ['/current/file.txt', '/current/folder'];
      const targetPath = '/new-location';
      const mockResponse: RestPerformActionResponse = {
        AffectedNodes: [],
        BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}],
      } as RestPerformActionResponse;
      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.moveNodes({currentPaths, targetPath});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledTimes(1);
      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith('move', {
        Nodes: currentPaths.map(Path => {
          return {Path};
        }),
        CopyMoveOptions: {TargetIsParent: true, TargetPath: targetPath},
        AwaitStatus: 'Finished',
        AwaitTimeout: '60000ms',
      });
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when the move action fails', async () => {
      const error = new Error('Move operation failed');
      mockNodeServiceApi.performAction.mockRejectedValueOnce(error);

      await expect(
        cellsAPI.moveNodes({currentPaths: ['/current/file.txt', '/current/folder'], targetPath: '/target'}),
      ).rejects.toBe(error);
    });
  });

  describe('renameNode', () => {
    it('renames a node with the correct parameters', async () => {
      const currentPath = '/folder/old-name.txt';
      const newName = 'new-name.txt';
      const mockResponse: RestPerformActionResponse = {
        Nodes: [
          {
            Path: '/folder/new-name.txt',
          },
        ],
      } as RestPerformActionResponse;

      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.renameNode({currentPath, newName});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith('move', {
        Nodes: [{Path: currentPath}],
        CopyMoveOptions: {TargetIsParent: false, TargetPath: '/folder/new-name.txt'},
        AwaitStatus: 'Finished',
        AwaitTimeout: '5000ms',
      });
      expect(result).toEqual(mockResponse);
    });

    it('handles root level files', async () => {
      const currentPath = '/file.txt';
      const newName = 'renamed.txt';
      const mockResponse: RestPerformActionResponse = {
        Nodes: [
          {
            Path: '/renamed.txt',
          },
        ],
      } as RestPerformActionResponse;

      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.renameNode({currentPath, newName});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith('move', {
        Nodes: [{Path: currentPath}],
        CopyMoveOptions: {TargetIsParent: false, TargetPath: '/renamed.txt'},
        AwaitStatus: 'Finished',
        AwaitTimeout: '5000ms',
      });
      expect(result).toEqual(mockResponse);
    });

    it('handles files in nested directories', async () => {
      const currentPath = '/folder/subfolder/file.txt';
      const newName = 'renamed.txt';
      const mockResponse: RestPerformActionResponse = {
        Nodes: [
          {
            Path: '/folder/subfolder/renamed.txt',
          },
        ],
      } as RestPerformActionResponse;

      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.renameNode({currentPath, newName});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith('move', {
        Nodes: [{Path: currentPath}],
        CopyMoveOptions: {TargetIsParent: false, TargetPath: '/folder/subfolder/renamed.txt'},
        AwaitStatus: 'Finished',
        AwaitTimeout: '5000ms',
      });
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when rename operation fails', async () => {
      const currentPath = '/folder/file.txt';
      const newName = 'renamed.txt';
      const errorMessage = 'Rename operation failed';

      mockNodeServiceApi.performAction.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.renameNode({currentPath, newName})).rejects.toThrow(errorMessage);
    });

    it('handles empty current path', async () => {
      const currentPath = '';
      const newName = 'renamed.txt';
      const errorMessage = 'Invalid path';

      mockNodeServiceApi.performAction.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.renameNode({currentPath, newName})).rejects.toThrow(errorMessage);
    });

    it('handles empty new name', async () => {
      const currentPath = '/folder/file.txt';
      const newName = '';
      const mockResponse: RestPerformActionResponse = {
        Nodes: [
          {
            Path: '/folder/',
          },
        ],
      } as RestPerformActionResponse;

      mockNodeServiceApi.performAction.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.renameNode({currentPath, newName});

      expect(mockNodeServiceApi.performAction).toHaveBeenCalledWith('move', {
        Nodes: [{Path: currentPath}],
        CopyMoveOptions: {TargetIsParent: false, TargetPath: '/folder/'},
        AwaitStatus: 'Finished',
        AwaitTimeout: '5000ms',
      });
      expect(result).toEqual(mockResponse);
    });
  });

  describe('promoteNodeDraft', () => {
    it('promotes a file draft with the correct parameters', async () => {
      const uuid = 'file-uuid';
      const versionId = 'version-uuid';
      const mockResponse = {
        Success: true,
        Node: {
          Uuid: uuid,
          Path: '/test.txt',
        },
      };

      mockNodeServiceApi.promoteVersion.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.promoteNodeDraft({uuid, versionId});

      expect(mockNodeServiceApi.promoteVersion).toHaveBeenCalledWith(
        uuid,
        versionId,
        {Publish: true},
        {'axios-retry': {retries: 3}},
      );
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when promotion fails', async () => {
      const uuid = 'file-uuid';
      const versionId = 'version-uuid';
      const errorMessage = 'Promotion failed';

      mockNodeServiceApi.promoteVersion.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.promoteNodeDraft({uuid, versionId})).rejects.toThrow(errorMessage);
    });

    it('handles empty UUID or versionId', async () => {
      const emptyUuid = '';
      const versionId = 'version-uuid';
      const errorMessage = 'Invalid UUID';

      mockNodeServiceApi.promoteVersion.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.promoteNodeDraft({uuid: emptyUuid, versionId})).rejects.toThrow(errorMessage);
    });
  });

  describe('deleteNodeDraft', () => {
    it('deletes a file draft with the correct parameters', async () => {
      const uuid = 'file-uuid';
      const versionId = 'version-uuid';
      const mockResponse = {
        Success: true,
        Uuid: uuid,
      };

      mockNodeServiceApi.deleteVersion.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.deleteNodeDraft({uuid, versionId});

      expect(mockNodeServiceApi.deleteVersion).toHaveBeenCalledWith(uuid, versionId, {'axios-retry': {retries: 3}});
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when deletion fails', async () => {
      const uuid = 'file-uuid';
      const versionId = 'version-uuid';
      const errorMessage = 'Version deletion failed';

      mockNodeServiceApi.deleteVersion.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.deleteNodeDraft({uuid, versionId})).rejects.toThrow(errorMessage);
    });

    it('handles empty UUID or versionId', async () => {
      const uuid = 'file-uuid';
      const emptyVersionId = '';
      const errorMessage = 'Invalid Version ID';

      mockNodeServiceApi.deleteVersion.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.deleteNodeDraft({uuid, versionId: emptyVersionId})).rejects.toThrow(errorMessage);
    });
  });

  describe('deleteNodePublicLink', () => {
    it('deletes a file public link with the correct UUID', async () => {
      const uuid = 'file-uuid';
      const mockResponse = {} as RestPublicLinkDeleteSuccess;

      mockNodeServiceApi.deletePublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.deleteNodePublicLink({uuid});

      expect(mockNodeServiceApi.deletePublicLink).toHaveBeenCalledWith(uuid);
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when link deletion fails', async () => {
      const uuid = 'file-uuid';
      const errorMessage = 'Public link deletion failed';

      mockNodeServiceApi.deletePublicLink.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.deleteNodePublicLink({uuid})).rejects.toThrow(errorMessage);
    });

    it('handles empty UUID', async () => {
      const emptyUuid = '';
      const errorMessage = 'Invalid UUID';

      mockNodeServiceApi.deletePublicLink.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.deleteNodePublicLink({uuid: emptyUuid})).rejects.toThrow(errorMessage);
    });
  });

  describe('lookupNodeByPath', () => {
    it('retrieves a file by its path', async () => {
      const filePath = `/${TEST_FILE_PATH}`;
      const mockNode: RestNode = {
        Path: filePath,
        Uuid: 'file-uuid',
      } as RestNode;
      const mockResponse: RestNodeCollection = {
        Nodes: [mockNode],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.lookupNodeByPath({path: filePath});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Nodes: [{Path: filePath}]},
        Flags: ['WithPreSignedURLs'],
      });
      expect(result).toEqual(mockNode);
    });

    it('throws an error when file with path is not found', async () => {
      const filePath = '/non-existent-file.txt';
      const mockResponse: RestNodeCollection = {
        Nodes: [],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await expect(cellsAPI.lookupNodeByPath({path: filePath})).rejects.toThrow(`File not found: ${filePath}`);
    });

    it('propagates errors from the NodeServiceApi', async () => {
      const filePath = `/${TEST_FILE_PATH}`;
      const errorMessage = 'API error';

      mockNodeServiceApi.lookup.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.lookupNodeByPath({path: filePath})).rejects.toThrow(errorMessage);
    });
  });

  describe('lookupNodeByUuid', () => {
    it('retrieves a file by its UUID', async () => {
      const fileUuid = 'file-uuid';
      const mockNode: RestNode = {
        Path: `/${TEST_FILE_PATH}`,
        Uuid: fileUuid,
      } as RestNode;
      const mockResponse: RestNodeCollection = {
        Nodes: [mockNode],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.lookupNodeByUuid({uuid: fileUuid});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Nodes: [{Uuid: fileUuid}]},
        Flags: ['WithPreSignedURLs'],
      });
      expect(result).toEqual(mockNode);
    });

    it('throws an error when file with UUID is not found', async () => {
      const fileUuid = 'non-existent-uuid';
      const mockResponse: RestNodeCollection = {
        Nodes: [],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await expect(cellsAPI.lookupNodeByUuid({uuid: fileUuid})).rejects.toThrow(`File not found: ${fileUuid}`);
    });

    it('propagates errors from the NodeServiceApi', async () => {
      const fileUuid = 'file-uuid';
      const errorMessage = 'API error';

      mockNodeServiceApi.lookup.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.lookupNodeByUuid({uuid: fileUuid})).rejects.toThrow(errorMessage);
    });
  });

  describe('getNodeVersions', () => {
    it('retrieves versions for a file by UUID', async () => {
      const fileUuid = 'file-uuid';
      const mockVersions = [
        {
          VersionId: 'version-uuid-1',
        },
        {
          VersionId: 'version-uuid-2',
        },
      ] as unknown as RestVersion[];

      const mockResponse = {
        Versions: mockVersions,
      };

      mockNodeServiceApi.nodeVersions = vi.fn().mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.getNodeVersions({uuid: fileUuid});

      expect(mockNodeServiceApi.nodeVersions).toHaveBeenCalledWith(fileUuid, {FilterBy: 'VersionsAll'});
      expect(result).toEqual(mockVersions);
    });

    it('returns empty array when file has no versions', async () => {
      const fileUuid = 'file-uuid';
      const mockResponse = {
        Versions: undefined,
      };

      mockNodeServiceApi.nodeVersions = vi.fn().mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.getNodeVersions({uuid: fileUuid});

      expect(mockNodeServiceApi.nodeVersions).toHaveBeenCalledWith(fileUuid, {FilterBy: 'VersionsAll'});
      expect(result).toEqual([]);
    });

    it('propagates errors from the NodeServiceApi', async () => {
      const fileUuid = 'file-uuid';
      const errorMessage = 'Failed to retrieve versions';

      mockNodeServiceApi.nodeVersions = vi.fn().mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.getNodeVersions({uuid: fileUuid})).rejects.toThrow(errorMessage);
    });
  });

  describe('getNodePublicLink', () => {
    it('retrieves a public link for a file', async () => {
      const uuid = 'file-uuid';
      const mockResponse = {
        Link: {
          Uuid: uuid,
          Label: 'Test Label',
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
        },
      } as RestShareLink;

      mockNodeServiceApi.getPublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.getNodePublicLink({uuid});

      expect(mockNodeServiceApi.getPublicLink).toHaveBeenCalledWith(uuid);
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when link retrieval fails', async () => {
      const uuid = 'file-uuid';
      const errorMessage = 'Link retrieval failed';

      mockNodeServiceApi.getPublicLink.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.getNodePublicLink({uuid})).rejects.toThrow(errorMessage);
    });

    it('handles empty UUID', async () => {
      const emptyUuid = '';
      const errorMessage = 'Invalid UUID';

      mockNodeServiceApi.getPublicLink.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.getNodePublicLink({uuid: emptyUuid})).rejects.toThrow(errorMessage);
    });
  });

  describe('createNodePublicLink', () => {
    it('creates a public link for a file', async () => {
      const uuid = 'file-uuid';
      const label = 'Test Label';
      const mockResponse = {
        Link: {
          Uuid: uuid,
          Label: label,
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
        },
      } as RestShareLink;

      mockNodeServiceApi.createPublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.createNodePublicLink({
        uuid,
        link: {
          Label: label,
          Permissions: ['Preview', 'Download'],
        },
      });

      expect(mockNodeServiceApi.createPublicLink).toHaveBeenCalledWith(uuid, {
        Link: {
          Label: label,
          Permissions: ['Preview', 'Download'],
        },
      });
      expect(result).toEqual(mockResponse);
    });

    it('creates a public link without a label', async () => {
      const uuid = 'file-uuid';
      const mockResponse = {
        Link: {
          Uuid: uuid,
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
        },
      } as RestShareLink;

      mockNodeServiceApi.createPublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.createNodePublicLink({
        uuid,
        link: {
          Permissions: ['Preview', 'Download'],
        },
      });

      expect(mockNodeServiceApi.createPublicLink).toHaveBeenCalledWith(uuid, {
        Link: {
          Permissions: ['Preview', 'Download'],
        },
      });
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when link creation fails', async () => {
      const uuid = 'file-uuid';
      const label = 'Test Label';
      const errorMessage = 'Link creation failed';

      mockNodeServiceApi.createPublicLink.mockRejectedValueOnce(new Error(errorMessage));

      await expect(
        cellsAPI.createNodePublicLink({
          uuid,
          link: {Label: label, Permissions: ['Preview', 'Download']},
        }),
      ).rejects.toThrow(errorMessage);
    });

    it('handles empty UUID', async () => {
      const emptyUuid = '';
      const label = 'Test Label';
      const errorMessage = 'Invalid UUID';

      mockNodeServiceApi.createPublicLink.mockRejectedValueOnce(new Error(errorMessage));

      await expect(
        cellsAPI.createNodePublicLink({
          uuid: emptyUuid,
          link: {Label: label, Permissions: ['Preview', 'Download']},
        }),
      ).rejects.toThrow(errorMessage);
    });

    it('creates a password-protected public link', async () => {
      const uuid = 'file-uuid';
      const label = 'Protected File';
      const password = 'secret123';
      const mockResponse = {
        Link: {
          Uuid: uuid,
          Label: label,
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
          PasswordRequired: true,
        },
      } as RestShareLink;

      mockNodeServiceApi.createPublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.createNodePublicLink({
        uuid,
        link: {
          Label: label,
          Permissions: ['Preview', 'Download'],
        },
        createPassword: password,
        passwordEnabled: true,
      });

      expect(mockNodeServiceApi.createPublicLink).toHaveBeenCalledWith(uuid, {
        Link: {
          Label: label,
          Permissions: ['Preview', 'Download'],
          PasswordRequired: true,
        },
        CreatePassword: password,
        PasswordEnabled: true,
      });
      expect(result).toEqual(mockResponse);
    });

    it('creates a public link with expiration time', async () => {
      const uuid = 'file-uuid';
      const label = 'Temporary File';
      const accessEnd = '1765839600';
      const mockResponse = {
        Link: {
          Uuid: uuid,
          Label: label,
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
          AccessEnd: accessEnd,
        },
      } as RestShareLink;

      mockNodeServiceApi.createPublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.createNodePublicLink({
        uuid,
        link: {
          Label: label,
          Permissions: ['Preview', 'Download'],
          AccessEnd: accessEnd,
        },
      });

      expect(mockNodeServiceApi.createPublicLink).toHaveBeenCalledWith(uuid, {
        Link: {
          Label: label,
          Permissions: ['Preview', 'Download'],
          AccessEnd: accessEnd,
        },
      });
      expect(result).toEqual(mockResponse);
    });

    it('creates a password-protected link with expiration', async () => {
      const uuid = 'file-uuid';
      const label = 'Secure Temporary File';
      const password = 'secret123';
      const accessEnd = '1765839600';
      const mockResponse = {
        Link: {
          Uuid: uuid,
          Label: label,
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
          PasswordRequired: true,
          AccessEnd: accessEnd,
        },
      } as RestShareLink;

      mockNodeServiceApi.createPublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.createNodePublicLink({
        uuid,
        link: {
          Label: label,
          Permissions: ['Preview', 'Download'],
          AccessEnd: accessEnd,
        },
        createPassword: password,
        passwordEnabled: true,
      });

      expect(mockNodeServiceApi.createPublicLink).toHaveBeenCalledWith(uuid, {
        Link: {
          Label: label,
          Permissions: ['Preview', 'Download'],
          PasswordRequired: true,
          AccessEnd: accessEnd,
        },
        CreatePassword: password,
        PasswordEnabled: true,
      });
      expect(result).toEqual(mockResponse);
    });
  });

  describe('updateNodePublicLink', () => {
    it('updates a public link label', async () => {
      const linkUuid = 'link-uuid';
      const newLabel = 'Updated Label';
      const mockResponse = {
        Link: {
          Uuid: linkUuid,
          Label: newLabel,
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
        },
      } as RestShareLink;

      mockNodeServiceApi.updatePublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.updateNodePublicLink({
        linkUuid,
        link: {
          Label: newLabel,
        },
      });

      expect(mockNodeServiceApi.updatePublicLink).toHaveBeenCalledWith(linkUuid, {
        Link: {
          Label: newLabel,
        },
      });
      expect(result).toEqual(mockResponse);
    });

    it('sets initial password on existing link', async () => {
      const linkUuid = 'link-uuid';
      const password = 'newPassword123';
      const mockResponse = {
        Link: {
          Uuid: linkUuid,
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
          PasswordRequired: true,
        },
      } as RestShareLink;

      mockNodeServiceApi.updatePublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.updateNodePublicLink({
        linkUuid,
        link: {},
        createPassword: password,
        passwordEnabled: true,
      });

      expect(mockNodeServiceApi.updatePublicLink).toHaveBeenCalledWith(linkUuid, {
        Link: {
          PasswordRequired: true,
        },
        CreatePassword: password,
        PasswordEnabled: true,
      });
      expect(result).toEqual(mockResponse);
    });

    it('updates existing password', async () => {
      const linkUuid = 'link-uuid';
      const newPassword = 'updatedPassword456';
      const mockResponse = {
        Link: {
          Uuid: linkUuid,
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
          PasswordRequired: true,
        },
      } as RestShareLink;

      mockNodeServiceApi.updatePublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.updateNodePublicLink({
        linkUuid,
        link: {},
        updatePassword: newPassword,
        passwordEnabled: true,
      });

      expect(mockNodeServiceApi.updatePublicLink).toHaveBeenCalledWith(linkUuid, {
        Link: {
          PasswordRequired: true,
        },
        UpdatePassword: newPassword,
        PasswordEnabled: true,
      });
      expect(result).toEqual(mockResponse);
    });

    it('removes password protection from link', async () => {
      const linkUuid = 'link-uuid';
      const mockResponse = {
        Link: {
          Uuid: linkUuid,
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
          PasswordRequired: false,
        },
      } as RestShareLink;

      mockNodeServiceApi.updatePublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.updateNodePublicLink({
        linkUuid,
        link: {},
        passwordEnabled: false,
      });

      expect(mockNodeServiceApi.updatePublicLink).toHaveBeenCalledWith(linkUuid, {
        Link: {
          PasswordRequired: false,
        },
        PasswordEnabled: false,
      });
      expect(result).toEqual(mockResponse);
    });

    it('sets expiration time on link', async () => {
      const linkUuid = 'link-uuid';
      const accessEnd = '1765839600';
      const mockResponse = {
        Link: {
          Uuid: linkUuid,
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
          AccessEnd: accessEnd,
        },
      } as RestShareLink;

      mockNodeServiceApi.updatePublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.updateNodePublicLink({
        linkUuid,
        link: {
          AccessEnd: accessEnd,
        },
      });

      expect(mockNodeServiceApi.updatePublicLink).toHaveBeenCalledWith(linkUuid, {
        Link: {
          AccessEnd: accessEnd,
        },
      });
      expect(result).toEqual(mockResponse);
    });

    it('removes expiration time from link', async () => {
      const linkUuid = 'link-uuid';
      const mockResponse = {
        Link: {
          Uuid: linkUuid,
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
        },
      } as RestShareLink;

      mockNodeServiceApi.updatePublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.updateNodePublicLink({
        linkUuid,
        link: {},
      });

      expect(mockNodeServiceApi.updatePublicLink).toHaveBeenCalledWith(linkUuid, {
        Link: {},
      });
      expect(result).toEqual(mockResponse);
    });

    it('updates multiple properties at once', async () => {
      const linkUuid = 'link-uuid';
      const newLabel = 'Updated Secure File';
      const newPassword = 'newPassword789';
      const accessEnd = '1765839600';
      const mockResponse = {
        Link: {
          Uuid: linkUuid,
          Label: newLabel,
          LinkHash: 'hash123',
          LinkUrl: 'https://example.com/link',
          Permissions: ['Preview', 'Download'],
          PasswordRequired: true,
          AccessEnd: accessEnd,
        },
      } as RestShareLink;

      mockNodeServiceApi.updatePublicLink.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.updateNodePublicLink({
        linkUuid,
        link: {
          Label: newLabel,
          AccessEnd: accessEnd,
        },
        updatePassword: newPassword,
        passwordEnabled: true,
      });

      expect(mockNodeServiceApi.updatePublicLink).toHaveBeenCalledWith(linkUuid, {
        Link: {
          Label: newLabel,
          PasswordRequired: true,
          AccessEnd: accessEnd,
        },
        UpdatePassword: newPassword,
        PasswordEnabled: true,
      });
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when update fails', async () => {
      const linkUuid = 'link-uuid';
      const errorMessage = 'Update failed';

      mockNodeServiceApi.updatePublicLink.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.updateNodePublicLink({linkUuid, link: {Label: 'New Label'}})).rejects.toThrow(errorMessage);
    });
  });

  describe('searchNodes', () => {
    it('searches for files by filename phrase', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {
        Nodes: [
          {
            Path: '/test.txt',
            Uuid: 'file-uuid-1',
          },
          {
            Path: '/folder/test-file.txt',
            Uuid: 'file-uuid-2',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({phrase: searchPhrase});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
      expect(result).toEqual(mockResponse);
    });

    it('searches for deleted files when deleted is true', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {
        Nodes: [
          {
            Path: '/deleted-test.txt',
            Uuid: 'file-uuid-1',
          },
          {
            Path: '/folder/deleted-test-file.txt',
            Uuid: 'file-uuid-2',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({phrase: searchPhrase, deleted: true});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Only',
          },
          Metadata: [],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
      expect(result).toEqual(mockResponse);
    });

    it('uses default values when limit and offset are not provided', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {
        Nodes: [
          {
            Path: '/test.txt',
            Uuid: 'file-uuid-1',
          },
          {
            Path: '/folder/test-file.txt',
            Uuid: 'file-uuid-2',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({phrase: searchPhrase});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
      expect(result).toEqual(mockResponse);
    });

    it('respects custom limit and offset parameters', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {
        Nodes: [
          {
            Path: '/test.txt',
            Uuid: 'file-uuid-1',
          },
          {
            Path: '/folder/test-file.txt',
            Uuid: 'file-uuid-2',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({
        phrase: searchPhrase,
        limit: 5,
        offset: 10,
      });

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '5',
        Offset: '10',
      });
      expect(result).toEqual(mockResponse);
    });

    it('respects custom sorting parameters', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {
        Nodes: [
          {
            Path: '/test.txt',
            Uuid: 'file-uuid-1',
          },
          {
            Path: '/folder/test-file.txt',
            Uuid: 'file-uuid-2',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({
        phrase: searchPhrase,
        sortBy: 'name',
        sortDirection: 'asc',
      });

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
        SortField: 'name',
        SortDirDesc: false,
      });
      expect(result).toEqual(mockResponse);
    });

    it('handles descending sort direction', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {
        Nodes: [
          {
            Path: '/test.txt',
            Uuid: 'file-uuid-1',
          },
          {
            Path: '/folder/test-file.txt',
            Uuid: 'file-uuid-2',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({
        phrase: searchPhrase,
        sortBy: 'size',
        sortDirection: 'desc',
      });

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
        SortField: 'size',
        SortDirDesc: true,
      });
      expect(result).toEqual(mockResponse);
    });

    it('filters by type when provided', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {
        Nodes: [
          {
            Path: '/test.txt',
            Uuid: 'file-uuid-1',
            Type: 'LEAF',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({
        phrase: searchPhrase,
        type: 'LEAF',
      });

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'LEAF',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
      expect(result).toEqual(mockResponse);
    });

    it('returns empty collection when no files match search phrase', async () => {
      const searchPhrase = 'nonexistent';
      const mockResponse: RestNodeCollection = {
        Nodes: [],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({phrase: searchPhrase});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
      expect(result).toEqual(mockResponse);
    });

    it('omits the Text filter and lists non-recursively for an empty search phrase', async () => {
      const searchPhrase = '';
      const mockResponse: RestNodeCollection = {
        Nodes: [],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({phrase: searchPhrase});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: false},
        Filters: {
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
        SortField: undefined,
        SortDirDesc: undefined,
      });
      expect(result).toEqual(mockResponse);
    });

    it('recurses for an empty phrase when recursive is explicitly requested', async () => {
      const mockResponse: RestNodeCollection = {Nodes: []} as RestNodeCollection;
      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await cellsAPI.searchNodes({phrase: '', recursive: true});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith(
        expect.objectContaining({
          Scope: {Root: {Path: ''}, Recursive: true},
        }),
      );
    });

    it('creates a Should metadata filter for a single tag', async () => {
      const searchPhrase = 'test';
      const tags = ['tag1'];
      const mockResponse: RestNodeCollection = {
        Nodes: [
          {
            Path: '/test.txt',
            Uuid: 'file-uuid-1',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({phrase: searchPhrase, tags});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [{Namespace: 'usermeta-tags', Term: 'tag1', Operation: 'Should'}],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
      expect(result).toEqual(mockResponse);
    });

    it('creates one Should metadata filter per selected tag', async () => {
      const searchPhrase = 'test';
      const tags = ['tag1', 'tag2'];
      const mockResponse: RestNodeCollection = {Nodes: []} as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await cellsAPI.searchNodes({phrase: searchPhrase, tags});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [
            {Namespace: 'usermeta-tags', Term: 'tag1', Operation: 'Should'},
            {Namespace: 'usermeta-tags', Term: 'tag2', Operation: 'Should'},
          ],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
    });

    it('handles empty tags array', async () => {
      const searchPhrase = 'test';
      const tags: string[] = [];
      const mockResponse: RestNodeCollection = {
        Nodes: [
          {
            Path: '/test.txt',
            Uuid: 'file-uuid-1',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({phrase: searchPhrase, tags});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
      expect(result).toEqual(mockResponse);
    });

    it('searches for files within a specific path when provided', async () => {
      const searchPhrase = 'test';
      const specificPath = '/conversations/abc123';
      const mockResponse: RestNodeCollection = {
        Nodes: [
          {
            Path: '/conversations/abc123/test.txt',
            Uuid: 'file-uuid-1',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({phrase: searchPhrase, path: specificPath});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: specificPath}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
      expect(result).toEqual(mockResponse);
    });

    it('uses default root path when path is not provided', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {
        Nodes: [
          {
            Path: '/test.txt',
            Uuid: 'file-uuid-1',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.searchNodes({phrase: searchPhrase});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {
            Deleted: 'Not',
          },
          Metadata: [],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
      expect(result).toEqual(mockResponse);
    });

    it('filters by a single mime type with Must operation', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {Nodes: []} as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await cellsAPI.searchNodes({phrase: searchPhrase, mimeTypes: ['image/*']});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {Deleted: 'Not'},
          Metadata: [{Namespace: 'mime', Term: 'image/*', Operation: 'Must'}],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
    });

    it('filters by multiple mime types with Should operation (OR)', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {Nodes: []} as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await cellsAPI.searchNodes({phrase: searchPhrase, mimeTypes: ['*presentation*', '*powerpoint*']});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {Deleted: 'Not'},
          Metadata: [
            {Namespace: 'mime', Term: '*presentation*', Operation: 'Should'},
            {Namespace: 'mime', Term: '*powerpoint*', Operation: 'Should'},
          ],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
    });

    it('omits mime metadata entries when mimeTypes is an empty array', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {Nodes: []} as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await cellsAPI.searchNodes({phrase: searchPhrase, mimeTypes: []});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith(
        expect.objectContaining({
          Filters: expect.objectContaining({Metadata: []}),
        }),
      );
    });

    it('sets Status.HasPublicLink to true when hasPublicLink is true', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {Nodes: []} as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await cellsAPI.searchNodes({phrase: searchPhrase, hasPublicLink: true});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith(
        expect.objectContaining({
          Filters: expect.objectContaining({
            Status: {Deleted: 'Not', HasPublicLink: true},
          }),
        }),
      );
    });

    it('sets Status.HasPublicLink to false when hasPublicLink is false', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {Nodes: []} as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await cellsAPI.searchNodes({phrase: searchPhrase, hasPublicLink: false});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith(
        expect.objectContaining({
          Filters: expect.objectContaining({
            Status: {Deleted: 'Not', HasPublicLink: false},
          }),
        }),
      );
    });

    it('omits Status.HasPublicLink when hasPublicLink is not provided', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {Nodes: []} as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await cellsAPI.searchNodes({phrase: searchPhrase});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith(
        expect.objectContaining({
          Filters: expect.objectContaining({
            Status: {Deleted: 'Not'},
          }),
        }),
      );
    });

    it('filters by a single creator with Must operation and JSON-stringified Term', async () => {
      const searchPhrase = 'test';
      const creatorId = '6840ecd8-8bf2-48e6-9637-654643d39a8b@staging.zinfra.io';
      const mockResponse: RestNodeCollection = {Nodes: []} as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await cellsAPI.searchNodes({phrase: searchPhrase, creatorIds: [creatorId]});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {Deleted: 'Not'},
          Metadata: [{Namespace: 'usermeta-owner-uuid', Term: JSON.stringify(creatorId), Operation: 'Must'}],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
    });

    it('filters by multiple creators with Should operation (OR)', async () => {
      const searchPhrase = 'test';
      const creatorIds = [
        '6840ecd8-8bf2-48e6-9637-654643d39a8b@staging.zinfra.io',
        '937f2cd8-cb00-487c-a1ea-889f010c58ba@staging.zinfra.io',
      ];
      const mockResponse: RestNodeCollection = {Nodes: []} as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await cellsAPI.searchNodes({phrase: searchPhrase, creatorIds});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {Deleted: 'Not'},
          Metadata: [
            {Namespace: 'usermeta-owner-uuid', Term: JSON.stringify(creatorIds[0]), Operation: 'Should'},
            {Namespace: 'usermeta-owner-uuid', Term: JSON.stringify(creatorIds[1]), Operation: 'Should'},
          ],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
    });

    it('omits creator metadata entries when creatorIds is an empty array', async () => {
      const searchPhrase = 'test';
      const mockResponse: RestNodeCollection = {Nodes: []} as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await cellsAPI.searchNodes({phrase: searchPhrase, creatorIds: []});

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith(
        expect.objectContaining({
          Filters: expect.objectContaining({Metadata: []}),
        }),
      );
    });

    it('combines tags, mime, creator and hasPublicLink filters in a single request', async () => {
      const searchPhrase = 'test';
      const tags = ['important'];
      const mimeTypes = ['image/*'];
      const creatorId = '6840ecd8-8bf2-48e6-9637-654643d39a8b@staging.zinfra.io';
      const mockResponse: RestNodeCollection = {Nodes: []} as RestNodeCollection;

      mockNodeServiceApi.lookup.mockResolvedValueOnce(createMockResponse(mockResponse));

      await cellsAPI.searchNodes({
        phrase: searchPhrase,
        tags,
        mimeTypes,
        creatorIds: [creatorId],
        hasPublicLink: true,
      });

      expect(mockNodeServiceApi.lookup).toHaveBeenCalledWith({
        Scope: {Root: {Path: ''}, Recursive: true},
        Filters: {
          Text: {SearchIn: 'BaseName', Term: searchPhrase},
          Type: 'UNKNOWN',
          Status: {Deleted: 'Not', HasPublicLink: true},
          Metadata: [
            {Namespace: 'usermeta-tags', Term: 'important', Operation: 'Should'},
            {Namespace: 'mime', Term: 'image/*', Operation: 'Must'},
            {Namespace: 'usermeta-owner-uuid', Term: JSON.stringify(creatorId), Operation: 'Must'},
          ],
        },
        Flags: ['WithPreSignedURLs'],
        Limit: '10',
        Offset: '0',
      });
    });
  });

  describe('createFile', () => {
    it('creates a file with the correct parameters and returns the response', async () => {
      const path = '/test.txt';
      const uuid = 'file-uuid';
      const versionId = 'version-uuid';
      const mockResponse = {
        Nodes: [
          {
            Path: path,
            Uuid: uuid,
            Type: 'LEAF',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.create.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.createFile({path, uuid, versionId});

      expect(mockNodeServiceApi.create).toHaveBeenCalledWith({
        Inputs: [
          {
            Type: 'LEAF',
            Locator: {Path: path.normalize('NFC')},
            ResourceUuid: uuid,
            VersionId: versionId,
          },
        ],
      });
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when file creation fails', async () => {
      const path = '/test.txt';
      const uuid = 'file-uuid';
      const versionId = 'version-uuid';
      const errorMessage = 'File creation failed';

      mockNodeServiceApi.create.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.createFile({path, uuid, versionId})).rejects.toThrow(errorMessage);
    });

    it('handles empty path and returns the response', async () => {
      const path = '';
      const uuid = 'file-uuid';
      const versionId = 'version-uuid';
      const mockResponse = {
        Nodes: [
          {
            Path: path,
            Uuid: uuid,
            Type: 'LEAF',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.create.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.createFile({path, uuid, versionId});

      expect(mockNodeServiceApi.create).toHaveBeenCalledWith({
        Inputs: [
          {
            Type: 'LEAF',
            Locator: {Path: path.normalize('NFC')},
            ResourceUuid: uuid,
            VersionId: versionId,
          },
        ],
      });
      expect(result).toEqual(mockResponse);
    });

    it('handles empty UUID', async () => {
      const path = '/test.txt';
      const uuid = '';
      const versionId = 'version-uuid';
      const errorMessage = 'Invalid UUID';

      mockNodeServiceApi.create.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.createFile({path, uuid, versionId})).rejects.toThrow(errorMessage);
    });
  });

  describe('createFolder', () => {
    it('creates a folder with the correct parameters and returns the response', async () => {
      const path = '/test-folder';
      const uuid = 'folder-uuid';
      const mockResponse = {
        Nodes: [
          {
            Path: path,
            Uuid: uuid,
            Type: 'COLLECTION',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.create.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.createFolder({path, uuid});

      expect(mockNodeServiceApi.create).toHaveBeenCalledWith({
        Inputs: [
          {
            Type: 'COLLECTION',
            Locator: {Path: path.normalize('NFC')},
            ResourceUuid: uuid,
            VersionId: '',
          },
        ],
      });
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when folder creation fails', async () => {
      const path = '/test-folder';
      const uuid = 'folder-uuid';
      const errorMessage = 'Folder creation failed';

      mockNodeServiceApi.create.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.createFolder({path, uuid})).rejects.toThrow(errorMessage);
    });

    it('handles empty path and returns the response', async () => {
      const path = '';
      const uuid = 'folder-uuid';
      const mockResponse = {
        Nodes: [
          {
            Path: path,
            Uuid: uuid,
            Type: 'COLLECTION',
          },
        ],
      } as RestNodeCollection;

      mockNodeServiceApi.create.mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.createFolder({path, uuid});

      expect(mockNodeServiceApi.create).toHaveBeenCalledWith({
        Inputs: [
          {
            Type: 'COLLECTION',
            Locator: {Path: path.normalize('NFC')},
            ResourceUuid: uuid,
            VersionId: '',
          },
        ],
      });
      expect(result).toEqual(mockResponse);
    });

    it('handles empty UUID', async () => {
      const path = '/test-folder';
      const uuid = '';
      const errorMessage = 'Invalid UUID';

      mockNodeServiceApi.create.mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.createFolder({path, uuid})).rejects.toThrow(errorMessage);
    });
  });

  describe('getAllTags', () => {
    it('retrieves all tags successfully', async () => {
      const mockResponse = {
        Values: ['tag1', 'tag2', 'tag3'],
      };

      mockNodeServiceApi.listNamespaceValues = vi.fn().mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.getAllTags();

      expect(mockNodeServiceApi.listNamespaceValues).toHaveBeenCalledWith('usermeta-tags');
      expect(result).toEqual(mockResponse);
    });

    it('returns empty array when no tags exist', async () => {
      const mockResponse = {
        Values: [],
      };

      mockNodeServiceApi.listNamespaceValues = vi.fn().mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.getAllTags();

      expect(mockNodeServiceApi.listNamespaceValues).toHaveBeenCalledWith('usermeta-tags');
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when tag retrieval fails', async () => {
      const errorMessage = 'Failed to retrieve tags';

      mockNodeServiceApi.listNamespaceValues = vi.fn().mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.getAllTags()).rejects.toThrow(errorMessage);
    });
  });

  describe('setNodeTags', () => {
    it('sets tags for a node successfully', async () => {
      const uuid = 'file-uuid';
      const tags = ['tag1', 'tag2', 'tag3'];
      const mockResponse = {
        Uuid: uuid,
        Meta: {
          'usermeta-tags': tags.join(','),
        },
      };

      mockNodeServiceApi.patchNode = vi.fn().mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.setNodeTags({uuid, tags});

      expect(mockNodeServiceApi.patchNode).toHaveBeenCalledWith(uuid, {
        MetaUpdates: [
          {
            Operation: 'PUT',
            UserMeta: {Namespace: 'usermeta-tags', JsonValue: `"${tags.join(',')}"`},
          },
        ],
      });
      expect(result).toEqual(mockResponse);
    });

    it('sets empty tags array successfully', async () => {
      const uuid = 'file-uuid';
      const tags: string[] = [];
      const mockResponse = {
        Uuid: uuid,
        Meta: {
          'usermeta-tags': '',
        },
      };

      mockNodeServiceApi.patchNode = vi.fn().mockResolvedValueOnce(createMockResponse(mockResponse));

      const result = await cellsAPI.setNodeTags({uuid, tags});

      expect(mockNodeServiceApi.patchNode).toHaveBeenCalledWith(uuid, {
        MetaUpdates: [
          {
            Operation: 'DELETE',
            UserMeta: {Namespace: 'usermeta-tags', JsonValue: '""'},
          },
        ],
      });
      expect(result).toEqual(mockResponse);
    });

    it('propagates errors when setting tags fails', async () => {
      const uuid = 'file-uuid';
      const tags = ['tag1', 'tag2'];
      const errorMessage = 'Failed to set tags';

      mockNodeServiceApi.patchNode = vi.fn().mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.setNodeTags({uuid, tags})).rejects.toThrow(errorMessage);
    });

    it('handles empty UUID', async () => {
      const uuid = '';
      const tags = ['tag1', 'tag2'];
      const errorMessage = 'Invalid UUID';

      mockNodeServiceApi.patchNode = vi.fn().mockRejectedValueOnce(new Error(errorMessage));

      await expect(cellsAPI.setNodeTags({uuid, tags})).rejects.toThrow(errorMessage);
    });
  });
});

const TEST_FILE_NAME = 'test.txt';
const TEST_FILE_CONTENT = 'test content';
const TEST_FILE_TYPE = 'text/plain';
const TEST_FOLDER_PATH = 'folder';
const TEST_FILE_PATH = `${TEST_FOLDER_PATH}/${TEST_FILE_NAME}`;
const MOCKED_UUID = 'mocked-uuid';

function createMockResponse<T>(data: T): AxiosResponse<T> {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config: {headers: {}} as any,
  } as AxiosResponse;
}

class MockFile {
  name: string;
  type: string;
  size: number;
  content: string;
  lastModified: number = Date.now();
  webkitRelativePath: string = '';

  constructor(content: string[], name: string, options?: {type: string}) {
    this.content = content.join('');
    this.name = name;
    this.type = options?.type || '';
    this.size = this.content.length;
  }

  arrayBuffer(): Promise<ArrayBuffer> {
    return Promise.resolve(new ArrayBuffer(0));
  }

  slice(): Blob {
    return new Blob();
  }

  stream(): ReadableStream {
    return new ReadableStream();
  }

  text(): Promise<string> {
    return Promise.resolve(this.content);
  }
}

const File = global.File || MockFile;
