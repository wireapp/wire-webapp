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

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {GetObjectCommand, S3Client, S3ServiceException} from '@aws-sdk/client-s3';
import {Upload} from '@aws-sdk/lib-storage';
import {XhrHttpHandler} from '@aws-sdk/xhr-http-handler';
import {FetchHttpHandler} from '@smithy/fetch-http-handler';
import {NodeServiceApi} from 'cells-sdk-ts';
import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {isDefined} from 'ts-extras';

import nodeAssert from 'node:assert';

import {CellsStorageError} from './cellsStorage';
import {createAbortableXhrHttpHandler, MAX_QUEUE_SIZE, PART_SIZE, S3Service} from './s3Service';

import {AccessTokenStore} from '../../auth/accessTokenStore';
import {HttpClient} from '../../http/httpClient';
import {cellsConfigMock} from '../../mocks/cells';
import {nodePlatform} from '../../shims/node/platform';
import {CellsAPI} from '../cellsApi';

const reportedDetachedErrors: unknown[] = [];
const fireAndForgetInvokerForTest = createFireAndForgetInvoker({
  reportError(error: unknown) {
    reportedDetachedErrors.push(error);
  },
});

describe('S3Service', () => {
  let service: S3Service;
  let mockSend: Mock;
  let createdS3ClientConfigurations: ConstructorParameters<typeof S3Client>[0][];
  let createS3ClientForTest: Mock<(configuration: ConstructorParameters<typeof S3Client>[0]) => S3Client>;
  let createUploadForTest: Mock<
    (configuration: ConstructorParameters<typeof Upload>[0]) => Pick<Upload, 'on' | 'done'>
  >;

  function getLastS3ClientConfiguration(): Record<string, unknown> {
    const s3ClientConfiguration = createdS3ClientConfigurations.at(-1);
    nodeAssert(isDefined(s3ClientConfiguration), 'Expected an S3 client to be created');

    return s3ClientConfiguration as Record<string, unknown>;
  }

  function createS3ServiceForTest(options: {
    readonly accessTokenStore: AccessTokenStore;
    readonly config: ConstructorParameters<typeof S3Service>[0]['config'];
  }): S3Service {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 1_700_000_000_000_000n});

    return new S3Service({
      config: options.config,
      accessTokenStore: options.accessTokenStore,
      dependencies: {
        clock,
        createS3Client: createS3ClientForTest,
        createUpload: createUploadForTest,
      },
    });
  }

  afterEach(async () => {
    await fireAndForgetInvokerForTest.waitUntilAllSettled();
    expect(reportedDetachedErrors.splice(0)).toEqual([]);
  });

  beforeEach(() => {
    vi.clearAllMocks();

    mockSend = vi.fn().mockResolvedValue({});
    createdS3ClientConfigurations = [];
    const mockS3Client = {
      send: mockSend,
    } as unknown as S3Client;
    createS3ClientForTest = vi.fn((configuration: ConstructorParameters<typeof S3Client>[0]) => {
      createdS3ClientConfigurations.push(configuration);

      return mockS3Client;
    });
    const mockUpload = {
      on: vi.fn(),
      done: vi.fn().mockResolvedValue(undefined),
    } as unknown as Upload;
    createUploadForTest = vi.fn((_: ConstructorParameters<typeof Upload>[0]) => {
      return mockUpload as unknown as Pick<Upload, 'on' | 'done'>;
    });
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 1_700_000_000_000_000n});

    service = new S3Service({
      config: testConfig,
      accessTokenStore: {
        getAccessToken: vi.fn().mockReturnValue('test-access-token'),
        tokenExpirationDate: clock.currentUnixEpochMilliseconds + 1000,
      } as unknown as AccessTokenStore,
      dependencies: {
        clock,
        createS3Client: createS3ClientForTest,
        createUpload: createUploadForTest,
      },
    });
  });

  it('creates an S3Client with the correct configuration', () => {
    expect(createS3ClientForTest).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: testConfig.endpoint,
        forcePathStyle: true,
        region: testConfig.region,
        requestHandler: expect.any(XhrHttpHandler),
        requestChecksumCalculation: 'WHEN_REQUIRED',
      }),
    );
  });

  it('passes the upload abort signal to the XHR handler', async () => {
    const abortController = new AbortController();
    const request = {} as never;
    const handle = vi.spyOn(XhrHttpHandler.prototype, 'handle').mockResolvedValue({response: {} as never});

    try {
      const requestHandler = createAbortableXhrHttpHandler(abortController.signal);
      await requestHandler.handle(request);

      expect(handle).toHaveBeenCalledWith(request, expect.objectContaining({abortSignal: abortController.signal}));
    } finally {
      handle.mockRestore();
    }
  });

  it('rejects an XHR that completes without an HTTP response', async () => {
    const handle = vi.spyOn(XhrHttpHandler.prototype, 'handle').mockResolvedValue({response: {statusCode: 0} as never});
    const requestHandler = createAbortableXhrHttpHandler(new AbortController().signal);

    try {
      await expect(requestHandler.handle({} as never)).rejects.toThrow(
        'XHR request failed before receiving an HTTP response',
      );
    } finally {
      handle.mockRestore();
    }
  });

  it('aborts the underlying XHR when the upload signal is cancelled', async () => {
    const abortController = new AbortController();
    const xhr = {
      upload: {addEventListener: vi.fn()},
      addEventListener: vi.fn(),
      open: vi.fn(),
      setRequestHeader: vi.fn(),
      send: vi.fn(),
      abort: vi.fn(),
    };
    const originalXMLHttpRequestDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'XMLHttpRequest');
    const createXMLHttpRequestForTest = vi.fn(function XMLHttpRequestForTest(): typeof xhr {
      return xhr;
    });
    Object.defineProperty(globalThis, 'XMLHttpRequest', {
      configurable: true,
      value: createXMLHttpRequestForTest,
      writable: true,
    });

    try {
      const requestHandler = createAbortableXhrHttpHandler(abortController.signal);
      const pending = requestHandler.handle({
        protocol: 'https:',
        hostname: 's3.example.test',
        path: '/bucket/object',
        method: 'PUT',
        headers: {},
        query: {},
      } as never);

      await Promise.resolve();
      abortController.abort();

      await expect(pending).rejects.toMatchObject({name: 'AbortError'});
      expect(xhr.abort).toHaveBeenCalledTimes(1);
    } finally {
      if (originalXMLHttpRequestDescriptor === undefined) {
        Reflect.deleteProperty(globalThis, 'XMLHttpRequest');
      } else {
        Object.defineProperty(globalThis, 'XMLHttpRequest', originalXMLHttpRequestDescriptor);
      }
    }
  });

  describe('getObject', () => {
    it('uses a single-attempt header-signed GET and returns its stream', async () => {
      const body = new ReadableStream<Uint8Array>();
      mockSend.mockResolvedValueOnce({
        Body: {
          transformToWebStream: () => {
            return body;
          },
        },
        ContentType: 'application/zip',
      });
      const abortController = new AbortController();

      await expect(
        service.getObject({path: 'workspace/folder/space name-é-selection.zip', abortController}),
      ).resolves.toEqual({body, contentType: 'application/zip'});

      const clientConfig = getLastS3ClientConfiguration();
      expect(clientConfig).toEqual(
        expect.objectContaining({
          endpoint: testConfig.endpoint,
          forcePathStyle: true,
          region: testConfig.region,
          maxAttempts: 1,
          requestHandler: expect.any(FetchHttpHandler),
        }),
      );
      await expect((clientConfig.credentials as () => Promise<unknown>)()).resolves.toEqual({
        accessKeyId: 'test-api-key',
        secretAccessKey: 'gatewaysecret',
      });
      const command = mockSend.mock.calls[0][0] as GetObjectCommand;
      expect(command.input).toEqual({Bucket: testConfig.bucket, Key: 'workspace/folder/space name-é-selection.zip'});
      expect(mockSend).toHaveBeenCalledWith(command, {abortSignal: abortController.signal});
    });

    it('uses the normal access token as the signing key when no API key is configured', async () => {
      const accessTokenStore = {getAccessToken: vi.fn().mockReturnValue('normal-user-token')};
      mockSend.mockResolvedValueOnce({
        Body: {
          transformToWebStream: () => {
            return new ReadableStream<Uint8Array>();
          },
        },
      });
      const tokenService = createS3ServiceForTest({
        config: {...testConfig, apiKey: undefined},
        accessTokenStore: accessTokenStore as unknown as AccessTokenStore,
      });

      await tokenService.getObject({path: 'workspace/file.zip'});

      const clientConfig = getLastS3ClientConfiguration();
      await expect((clientConfig.credentials as () => Promise<unknown>)()).resolves.toEqual({
        accessKeyId: 'normal-user-token',
        secretAccessKey: 'gatewaysecret',
      });
    });

    it('signs the archive GET with the token refreshed during selection creation', async () => {
      const accessTokenStore = {getAccessToken: vi.fn().mockReturnValue('initial-token')};
      const storageService = createS3ServiceForTest({
        config: {...testConfig, apiKey: undefined},
        accessTokenStore: accessTokenStore as unknown as AccessTokenStore,
      });
      const createSelection = vi.fn(async () => {
        accessTokenStore.getAccessToken.mockReturnValue('refreshed-token');
        return {data: {Uuid: 'selection-id'}} as never;
      });
      const api = new CellsAPI({
        cookie: nodePlatform.cookie,
        fireAndForgetInvoker: fireAndForgetInvokerForTest,
        accessTokenStore: accessTokenStore as unknown as AccessTokenStore,
        httpClientConfig: {
          urls: {rest: 'https://cells.example.test', name: 'cells', ws: 'wss://cells.example.test'},
        },
        dependencies: {
          createCellsSdkClient: () => {
            return {createSelection} as unknown as NodeServiceApi;
          },
        },
      });
      api.initialize({cellsConfig: cellsConfigMock, httpClient: {client: {}} as HttpClient, storageService});
      mockSend.mockResolvedValueOnce({
        Body: {
          transformToWebStream: () => {
            return new ReadableStream<Uint8Array>();
          },
        },
        ContentType: 'application/zip',
      });

      await api.downloadSelectionArchive({paths: ['workspace/file.txt'], archiveParentPath: 'workspace'});

      expect(createSelection).toHaveBeenCalledTimes(1);
      expect(mockSend).toHaveBeenCalledTimes(1);
      const clientConfig = getLastS3ClientConfiguration();
      await expect((clientConfig.credentials as () => Promise<unknown>)()).resolves.toEqual({
        accessKeyId: 'refreshed-token',
        secretAccessKey: 'gatewaysecret',
      });
    });

    it('fails if Cells returned no response body', async () => {
      mockSend.mockResolvedValueOnce({ContentType: 'application/zip'});

      await expect(service.getObject({path: 'workspace/selection-id-selection.zip'})).rejects.toThrow(
        'Cells returned an empty archive response',
      );
    });

    it('propagates permission and transport failures without retrying', async () => {
      const error = new Error('Access denied');
      mockSend.mockRejectedValueOnce(error);

      await expect(service.getObject({path: 'workspace/selection-id-selection.zip'})).rejects.toBe(error);
      expect(mockSend).toHaveBeenCalledTimes(1);
    });
  });

  describe('putObject', () => {
    it('creates an Upload with the correct parameters', async () => {
      const mockUpload = {
        on: vi.fn(),
        done: vi.fn().mockResolvedValue(undefined),
      };

      createUploadForTest.mockImplementation(() => {
        return mockUpload as unknown as Pick<Upload, 'on' | 'done'>;
      });

      await service.putObject({path: testFilePath, file: testFile});

      expect(createUploadForTest).toHaveBeenCalledWith({
        client: expect.objectContaining({
          send: expect.any(Function),
        }),
        partSize: PART_SIZE,
        queueSize: MAX_QUEUE_SIZE,
        leavePartsOnError: false,
        params: {
          Bucket: testConfig.bucket,
          Body: testFile,
          Key: testFilePath,
          ContentType: testFile.type,
          ContentLength: testFile.size,
          Metadata: undefined,
        },
        abortController: undefined,
      });
    });

    it('includes metadata when provided', async () => {
      const metadata = {
        'test-key': 'test-value',
        'another-key': 'another-value',
      };

      const mockUpload = {
        on: vi.fn(),
        done: vi.fn().mockResolvedValue(undefined),
      };

      createUploadForTest.mockImplementation(() => {
        return mockUpload as unknown as Pick<Upload, 'on' | 'done'>;
      });

      await service.putObject({path: testFilePath, file: testFile, metadata});

      expect(createUploadForTest).toHaveBeenCalledWith(
        expect.objectContaining({
          params: expect.objectContaining({
            Metadata: metadata,
          }),
        }),
      );
    });

    it('handles EntityTooLarge errors with a specific error message', async () => {
      const error = createS3Error('EntityTooLarge', 'Entity too large');
      const mockUpload = {
        on: vi.fn(),
        done: vi.fn().mockRejectedValue(error),
      };

      createUploadForTest.mockImplementation(() => {
        return mockUpload as unknown as Pick<Upload, 'on' | 'done'>;
      });

      await expect(service.putObject({path: testFilePath, file: testFile})).rejects.toThrow(CellsStorageError);
      await expect(service.putObject({path: testFilePath, file: testFile})).rejects.toThrow(/The object was too large/);
    });

    it('handles other S3ServiceExceptions with a generic error message', async () => {
      const errorName = 'OtherError';
      const errorMessage = 'Some other error';
      const error = createS3Error(errorName, errorMessage);
      const mockUpload = {
        on: vi.fn(),
        done: vi.fn().mockRejectedValue(error),
      };

      createUploadForTest.mockImplementation(() => {
        return mockUpload as unknown as Pick<Upload, 'on' | 'done'>;
      });

      await expect(service.putObject({path: testFilePath, file: testFile})).rejects.toThrow(CellsStorageError);
      await expect(service.putObject({path: testFilePath, file: testFile})).rejects.toThrow(
        new RegExp(`Error from S3 while uploading object to.*${errorName}: ${errorMessage}`),
      );
    });

    it('passes through other types of errors without wrapping them', async () => {
      const error = new Error('Unexpected error');
      const mockUpload = {
        on: vi.fn(),
        done: vi.fn().mockRejectedValue(error),
      };

      createUploadForTest.mockImplementation(() => {
        return mockUpload as unknown as Pick<Upload, 'on' | 'done'>;
      });

      await expect(service.putObject({path: testFilePath, file: testFile})).rejects.toBe(error);
    });

    it('forwards every incremental progress event to the callback', async () => {
      const progressCallback = vi.fn();
      const mockUpload = {
        on: vi.fn().mockImplementation((event, callback) => {
          if (event === 'httpUploadProgress') {
            callback({loaded: 10, total: 100});
            callback({loaded: 45, total: 100});
            callback({loaded: 80, total: 100});
          }
        }),
        done: vi.fn().mockResolvedValue(undefined),
      };

      createUploadForTest.mockImplementation(() => {
        return mockUpload as unknown as Pick<Upload, 'on' | 'done'>;
      });

      await service.putObject({path: testFilePath, file: testFile, progressCallback});

      expect(progressCallback).toHaveBeenNthCalledWith(1, 0.1);
      expect(progressCallback).toHaveBeenNthCalledWith(2, 0.45);
      expect(progressCallback).toHaveBeenNthCalledWith(3, 0.8);
    });

    it('does not call progress callback when progress information is missing', async () => {
      const progressCallback = vi.fn();
      const mockUpload = {
        on: vi.fn().mockImplementation((event, callback) => {
          if (event === 'httpUploadProgress') {
            callback({loaded: undefined, total: undefined});
          }
        }),
        done: vi.fn().mockResolvedValue(undefined),
      };

      createUploadForTest.mockImplementation(() => {
        return mockUpload as unknown as Pick<Upload, 'on' | 'done'>;
      });

      await service.putObject({path: testFilePath, file: testFile, progressCallback});

      expect(progressCallback).not.toHaveBeenCalled();
    });

    it('does not set up progress listener when no callback is provided', async () => {
      const mockUpload = {
        on: vi.fn(),
        done: vi.fn().mockResolvedValue(undefined),
      };

      createUploadForTest.mockImplementation(() => {
        return mockUpload as unknown as Pick<Upload, 'on' | 'done'>;
      });

      await service.putObject({path: testFilePath, file: testFile});

      expect(mockUpload.on).not.toHaveBeenCalled();
    });
  });
});

class MockBlob {
  size: number = 0;
  type: string = '';
  slice = vi.fn().mockReturnThis();
  arrayBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(0));
  text = vi.fn().mockResolvedValue('');
  stream = vi.fn().mockReturnValue({locked: false, getReader: vi.fn()});
}

class MockFile {
  name: string;
  type: string;
  size: number;
  content: string;
  lastModified = Date.now();
  webkitRelativePath = '';

  constructor(content: string[], name: string, options?: {type: string}) {
    this.content = content.join('');
    this.name = name;
    this.type = options?.type || '';
    this.size = this.content.length;
  }

  arrayBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(0));
  slice = vi.fn().mockReturnValue(new MockBlob());
  stream = vi.fn().mockReturnValue({locked: false, getReader: vi.fn()});
  text = vi.fn().mockImplementation(() => {
    return Promise.resolve(this.content);
  });
}

const createS3Error = (name: string, message: string): S3ServiceException => {
  const error = new S3ServiceException({
    name,
    $metadata: {},
    message,
    $fault: 'client',
  });

  Object.defineProperties(error, {
    name: {value: name, enumerable: true},
    message: {value: message, enumerable: true},
  });

  return error;
};

const File = global.File || MockFile;

const testConfig = {
  apiKey: 'test-api-key',
  bucket: 'test-bucket',
  endpoint: 'https://s3.example.test',
  region: 'test-region',
};

const testFilePath = '/test/path/file.txt';
const testFileContent = 'test file content';
const testFileType = 'text/plain';
const testFile = new File([testFileContent], 'file.txt', {type: testFileType});
