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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {AxiosHeaders} from 'axios';
import {
  BackgroundActionInfoNameEnum,
  NodeServiceApi,
  LookupFilterMetaFilter,
  RestLookupRequest,
  RestCreateCheckResponse,
  RestDeleteVersionResponse,
  RestNode,
  RestNodeCollection,
  RestPerformActionResponse,
  RestPromoteVersionResponse,
  RestPublicLinkDeleteSuccess,
  RestShareLink,
  RestIncomingNode,
  RestNodeLocator,
  RestActionOptionsCopyMove,
  RestBackgroundAction,
  RestNamespaceValuesResponse,
  RestSelection,
  GetByUuidFlagsEnum,
} from 'cells-sdk-ts';
import {isDefined} from 'ts-extras';

import {Node, NodeVersions, RestNodeSchema, RestNodeVersionsSchema} from './cellsApi.schema';
import {CellsStorage} from './cellsStorage/cellsStorage';
import {S3Service} from './cellsStorage/s3Service';

import {getLogger} from '../../logger/getLogger';
import type {Logger} from '../../logger/logger';
import {AccessTokenStore} from '../auth/accessTokenStore';
import {HttpClient} from '../http/httpClient';
import type {CookiePlatform} from '../platform';

export type SortDirection = 'asc' | 'desc';

const CONFIGURATION_ERROR = 'CellsAPI is not initialized. Call initialize() before using any methods.';
const DEFAULT_LIMIT = 10;
const DEFAULT_OFFSET = 0;
const USER_META_TAGS_NAMESPACE = 'usermeta-tags';
const USER_META_OWNER_UUID_NAMESPACE = 'usermeta-owner-uuid';
const MIME_NAMESPACE = 'mime';
const ZIP_SIGNATURE_LENGTH = 4;
const INVALID_ZIP_SIGNATURE = 'Cells returned an invalid ZIP archive signature';
const ZIP_SIGNATURE_PK = 0x50;
const ZIP_SIGNATURE_K = 0x4b;
const ZIP_SIGNATURE_LOCAL_FILE = 0x03;
const ZIP_SIGNATURE_EMPTY_ARCHIVE = 0x05;
const ZIP_SIGNATURE_HEADER_END = 0x04;
const ZIP_SIGNATURE_EMPTY_END = 0x06;
const ZIP_LOCAL_FILE_HEADER_SIGNATURE = [
  ZIP_SIGNATURE_PK,
  ZIP_SIGNATURE_K,
  ZIP_SIGNATURE_LOCAL_FILE,
  ZIP_SIGNATURE_HEADER_END,
] as const;
const ZIP_EMPTY_ARCHIVE_SIGNATURE = [
  ZIP_SIGNATURE_PK,
  ZIP_SIGNATURE_K,
  ZIP_SIGNATURE_EMPTY_ARCHIVE,
  ZIP_SIGNATURE_EMPTY_END,
] as const;
const ZIP_SIGNATURES = [ZIP_LOCAL_FILE_HEADER_SIGNATURE, ZIP_EMPTY_ARCHIVE_SIGNATURE] as const;
const ZIP_READ_BYTES = 262_144; // 256 KiB

type ZipSourceReader = Pick<ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>, 'read' | 'cancel' | 'releaseLock'>;

const getZipSourceReader = (source: ReadableStream<Uint8Array>): ZipSourceReader => {
  try {
    const reader = source.getReader({mode: 'byob'});
    return {
      read: () => {
        return reader.read(new Uint8Array(ZIP_READ_BYTES));
      },
      cancel: reason => {
        return reader.cancel(reason);
      },
      releaseLock: () => {
        return reader.releaseLock();
      },
    };
  } catch (error) {
    if (!(error instanceof TypeError)) {
      throw error;
    }
  }

  // Some sources expose only a default reader. Copy its chunks before enqueueing them into a byte stream.
  const reader = source.getReader();
  return {
    async read() {
      const chunk = await reader.read();
      return chunk.done ? {done: true, value: undefined} : {done: false, value: chunk.value.slice()};
    },
    cancel: reason => {
      return reader.cancel(reason);
    },
    releaseLock: () => {
      return reader.releaseLock();
    },
  };
};

const isZipPrefix = (bytes: Uint8Array): boolean => {
  return ZIP_SIGNATURES.some(signature => {
    return signature.every((byte, index) => {
      return bytes[index] === byte;
    });
  });
};

const readZipPrefix = async (reader: ZipSourceReader): Promise<Uint8Array<ArrayBuffer>[]> => {
  const prefix = new Uint8Array(ZIP_SIGNATURE_LENGTH);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  while (offset < prefix.length) {
    const {done, value} = await reader.read();
    if (done) {
      throw new Error(INVALID_ZIP_SIGNATURE);
    }
    if (value.byteLength === 0) {
      continue;
    }

    const bytes = value.subarray(0, prefix.length - offset);
    prefix.set(bytes, offset);
    offset += bytes.byteLength;
    chunks.push(value);
  }

  if (!isZipPrefix(prefix)) {
    throw new Error(INVALID_ZIP_SIGNATURE);
  }
  return chunks;
};

const createZipChunkReader = (reader: ZipSourceReader): {read: ZipSourceReader['read']; clear: () => void} => {
  let prefixChunks: Uint8Array<ArrayBuffer>[] | undefined;

  return {
    async read() {
      prefixChunks ??= await readZipPrefix(reader);
      const chunk = prefixChunks.shift();
      return chunk === undefined ? reader.read() : {done: false, value: chunk};
    },
    clear(): void {
      prefixChunks = [];
    },
  };
};

/** Validates ordinary ZIP local-file and empty-archive signatures without draining the body. */
const validateZipStream = (source: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> => {
  const reader = getZipSourceReader(source);
  const chunks = createZipChunkReader(reader);
  let cancelled = false;
  let sourceCancellation: Promise<void> | undefined;

  const cancelSource = (reason?: unknown): Promise<void> => {
    sourceCancellation ??= reader.cancel(reason).finally(() => {
      reader.releaseLock();
    });
    return sourceCancellation;
  };

  return new ReadableStream(
    {
      type: 'bytes',
      async pull(controller) {
        try {
          const {done, value} = await chunks.read();
          if (cancelled) {
            return;
          }
          if (done) {
            reader.releaseLock();
            const pendingRead = controller.byobRequest;
            controller.close();
            pendingRead?.respond(0);
            return;
          }
          controller.enqueue(value);
        } catch (error) {
          if (cancelled) {
            return;
          }
          await cancelSource().catch(() => {
            // Keep the validation or read error, even if cancellation fails.
            return undefined;
          });
          if (!cancelled) {
            controller.error(error);
          }
        }
      },
      cancel(reason) {
        cancelled = true;
        return cancelSource(reason).finally(() => {
          chunks.clear();
        });
      },
    },
    {highWaterMark: 0},
  );
};

const uploadNetworkRetryConfig = {
  // Uploads have their own retry action, so keep automatic retries bounded while allowing transient recovery.
  'axios-retry': {
    retries: 3,
  },
} as const;

// A lost response does not mean the mutation failed. Never replay a bulk mutation automatically.
const bulkMutationNetworkRetryConfig = {
  'axios-retry': {
    retries: 0,
  },
} as const;

const getNodeUuidLocators = (uuids: readonly string[]): RestNodeLocator[] => {
  const uniqueUuids = [
    ...new Set(
      uuids.filter(uuid => {
        return uuid.trim().length > 0;
      }),
    ),
  ];

  if (uniqueUuids.length === 0) {
    throw new Error('At least one non-empty node UUID is required');
  }

  return uniqueUuids.map(Uuid => {
    return {Uuid};
  });
};

// Each selected tag is sent as its own metadata filter with the `Should` operation so the
// backend applies OR semantics across tags (a node matching any selected tag is returned).
// Matches the iOS client shape in WireMessaging RestAPI.swift.
function createTagMetadataFilters(tags: string[]): LookupFilterMetaFilter[] {
  return tags.map(tag => {
    return {
      Namespace: USER_META_TAGS_NAMESPACE,
      Term: tag,
      Operation: 'Should',
    };
  });
}

// TODO: remove the apiKey (from pydio and s3) once the Pydio backend has fully support for the auth with the Wire's access token
// If it's passed we use it to authenticate, instead of the access token
interface CellsConfig {
  pydio: {
    apiKey?: string;
    segment: string;
    url: string;
  };
  s3: {
    apiKey?: string;
    bucket: string;
    endpoint: string;
    region: string;
  };
}

type CellsAPIOptions = {
  readonly accessTokenStore: AccessTokenStore;
  readonly cookie: CookiePlatform;
  readonly dependencies?: Partial<CellsAPIDependencies>;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly httpClientConfig: HttpClient['config'];
};

type CellsAPIDependencies = {
  readonly createCellsSdkClient: (options: {readonly axiosInstance: HttpClient['client']}) => NodeServiceApi;
  readonly createCellsStorageService: (options: {
    readonly accessTokenStore: AccessTokenStore;
    readonly config: CellsConfig['s3'];
  }) => CellsStorage;
};

function createCellsSdkClient(options: {readonly axiosInstance: HttpClient['client']}): NodeServiceApi {
  return new NodeServiceApi(undefined, undefined, options.axiosInstance);
}

function createCellsStorageService(options: {
  readonly accessTokenStore: AccessTokenStore;
  readonly config: CellsConfig['s3'];
}): CellsStorage {
  return new S3Service(options);
}

export class CellsAPI {
  private readonly logger: Logger;
  private accessTokenStore: AccessTokenStore;
  private httpClientConfig: HttpClient['config'];
  private readonly cookie: CookiePlatform;
  private readonly fireAndForgetInvoker: FireAndForgetInvoker;
  private readonly dependencies: CellsAPIDependencies;
  private storageService: CellsStorage | null;
  private client: NodeServiceApi | null;

  constructor(options: CellsAPIOptions) {
    const dependencies: CellsAPIDependencies = {
      createCellsSdkClient: options.dependencies?.createCellsSdkClient ?? createCellsSdkClient,
      createCellsStorageService: options.dependencies?.createCellsStorageService ?? createCellsStorageService,
    };

    this.logger = getLogger('@wireapp/api-client/CellsAPI');
    this.accessTokenStore = options.accessTokenStore;
    this.httpClientConfig = options.httpClientConfig;
    this.cookie = options.cookie;
    this.fireAndForgetInvoker = options.fireAndForgetInvoker;
    this.dependencies = dependencies;
    this.storageService = null;
    this.client = null;
  }

  initialize(options: {cellsConfig: CellsConfig; httpClient?: HttpClient; storageService?: CellsStorage}): void {
    const http = isDefined(options.httpClient)
      ? options.httpClient
      : this.getHttpClient({cellsConfig: options.cellsConfig});

    this.storageService = isDefined(options.storageService)
      ? options.storageService
      : this.dependencies.createCellsStorageService({
          config: options.cellsConfig.s3,
          accessTokenStore: this.accessTokenStore,
        });
    this.client = this.dependencies.createCellsSdkClient({axiosInstance: http.client});
  }

  private getHttpClient({cellsConfig}: {cellsConfig: CellsConfig}): HttpClient {
    const baseHttpClientConfig = {
      ...this.httpClientConfig,
      urls: {...this.httpClientConfig.urls, rest: cellsConfig.pydio.url + cellsConfig.pydio.segment},
      headers: {...this.httpClientConfig.headers},
    };

    if (cellsConfig.pydio.apiKey !== undefined && cellsConfig.pydio.apiKey.length > 0) {
      return new HttpClient(
        {
          ...baseHttpClientConfig,
          headers: {...baseHttpClientConfig.headers, Authorization: `Bearer ${cellsConfig.pydio.apiKey}`},
        },
        this.accessTokenStore,
        {cookie: this.cookie, fireAndForgetInvoker: this.fireAndForgetInvoker},
      );
    }

    const http = new HttpClient(baseHttpClientConfig, this.accessTokenStore, {
      cookie: this.cookie,
      fireAndForgetInvoker: this.fireAndForgetInvoker,
    });

    // Add axios interceptor to automatically add Authorization header to every request
    // Althouht the HttpClient handles the authorization already (see _sendRequest), as we pass a custom axios instance to the NodeServiceApi, we need to add it manually
    http.client.interceptors.request.use(config => {
      const accessToken = this.accessTokenStore.getAccessToken();
      if (accessToken !== undefined && accessToken.length > 0) {
        const requestHeaders = AxiosHeaders.from(config.headers);
        requestHeaders.set('Authorization', `Bearer ${accessToken}`);
        config.headers = requestHeaders;
      }
      return config;
    });

    return http;
  }

  async uploadNodeDraft({
    uuid,
    versionId,
    path,
    file,
    autoRename = true,
    progressCallback,
    abortController,
  }: {
    uuid: string;
    versionId: string;
    path: string;
    file: File;
    autoRename?: boolean;
    progressCallback?: (progress: number) => void;
    abortController?: AbortController;
  }): Promise<RestCreateCheckResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    let filePath = `${path}`.normalize('NFC');

    const result = await this.client.createCheck(
      {
        Inputs: [{Type: 'LEAF', Locator: {Path: filePath, Uuid: uuid}, VersionId: versionId}],
        FindAvailablePath: true,
      },
      {signal: abortController?.signal, ...uploadNetworkRetryConfig},
    );

    const firstCreateCheckResult = result.data.Results?.[0];

    if (autoRename && firstCreateCheckResult?.Exists === true) {
      filePath = firstCreateCheckResult.NextPath ?? filePath;
    }

    const metadata = {
      'Draft-Mode': 'true',
      'Create-Resource-Uuid': uuid,
      'Create-Version-Id': versionId,
    };

    await this.storageService.putObject({path: filePath, file, metadata, progressCallback, abortController});

    return result.data;
  }

  async uploadNode({
    uuid,
    versionId,
    path,
    file,
    autoRename = true,
    progressCallback,
    abortController,
  }: {
    uuid: string;
    versionId: string;
    path: string;
    file: File;
    autoRename?: boolean;
    progressCallback?: (progress: number) => void;
    abortController?: AbortController;
  }): Promise<RestCreateCheckResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    let filePath = `${path}`.normalize('NFC');

    const result = await this.client.createCheck(
      {
        Inputs: [{Type: 'LEAF', Locator: {Path: filePath, Uuid: uuid}, VersionId: versionId}],
        FindAvailablePath: true,
      },
      {signal: abortController?.signal, ...uploadNetworkRetryConfig},
    );

    const firstCreateCheckResult = result.data.Results?.[0];

    if (autoRename && firstCreateCheckResult?.Exists === true) {
      filePath = firstCreateCheckResult.NextPath ?? filePath;
    }

    await this.storageService.putObject({path: filePath, file, progressCallback, abortController});

    return result.data;
  }

  async checkNodeCreation({
    path,
    uuid,
    versionId,
    type,
  }: {
    path: NonNullable<RestNodeLocator['Path']>;
    uuid: string;
    versionId: string;
    type: RestIncomingNode['Type'];
  }): Promise<RestCreateCheckResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.createCheck(
      {
        Inputs: [{Type: type, Locator: {Path: path.normalize('NFC'), Uuid: uuid}, VersionId: versionId}],
        FindAvailablePath: false,
      },
      uploadNetworkRetryConfig,
    );

    return result.data;
  }

  async promoteNodeDraft({uuid, versionId}: {uuid: string; versionId: string}): Promise<RestPromoteVersionResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.promoteVersion(uuid, versionId, {Publish: true}, uploadNetworkRetryConfig);

    return result.data;
  }

  async deleteNodeDraft({uuid, versionId}: {uuid: string; versionId: string}): Promise<RestDeleteVersionResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.deleteVersion(uuid, versionId, uploadNetworkRetryConfig);

    return result.data;
  }

  async deleteNode({
    uuid,
    permanently = false,
  }: {
    uuid: string;
    permanently?: boolean;
  }): Promise<RestPerformActionResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.performAction('delete', {
      Nodes: [{Uuid: uuid}],
      DeleteOptions: {PermanentDelete: permanently},
    });

    return result.data;
  }

  async deleteNodes({
    uuids,
    permanently = false,
  }: {
    uuids: readonly string[];
    permanently?: boolean;
  }): Promise<RestPerformActionResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.performAction(
      'delete',
      {Nodes: getNodeUuidLocators(uuids), DeleteOptions: {PermanentDelete: permanently}},
      undefined,
      bulkMutationNetworkRetryConfig,
    );

    return result.data;
  }

  async moveNode({
    currentPath,
    targetPath,
  }: {
    currentPath: RestNodeLocator['Path'];
    targetPath: RestActionOptionsCopyMove['TargetPath'];
  }): Promise<RestPerformActionResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.performAction('move', {
      Nodes: [{Path: currentPath}],
      CopyMoveOptions: {TargetIsParent: true, TargetPath: targetPath},
      AwaitStatus: 'Finished',
      AwaitTimeout: '5000ms',
    });

    return result.data;
  }

  async getBackgroundActionInfo({
    name,
    jobUuid,
  }: {
    name: BackgroundActionInfoNameEnum;
    jobUuid: string;
  }): Promise<RestBackgroundAction> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.backgroundActionInfo(name, jobUuid);
    return result.data;
  }

  async moveNodes({
    currentPaths,
    targetPath,
  }: {
    currentPaths: RestNodeLocator['Path'][];
    targetPath: RestActionOptionsCopyMove['TargetPath'];
  }): Promise<RestPerformActionResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.performAction('move', {
      Nodes: currentPaths.map(Path => {
        return {Path};
      }),
      CopyMoveOptions: {TargetIsParent: true, TargetPath: targetPath},
      AwaitStatus: 'Finished',
      AwaitTimeout: '60000ms',
    });

    return result.data;
  }

  async restoreNode({uuid}: {uuid: string}): Promise<RestPerformActionResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.performAction('restore', {Nodes: [{Uuid: uuid}]});

    return result.data;
  }

  async restoreNodes({uuids}: {uuids: readonly string[]}): Promise<RestPerformActionResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.performAction(
      'restore',
      {Nodes: getNodeUuidLocators(uuids)},
      undefined,
      bulkMutationNetworkRetryConfig,
    );

    return result.data;
  }

  async renameNode({currentPath, newName}: {currentPath: string; newName: string}): Promise<RestPerformActionResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const basePath = currentPath.split('/').slice(0, -1).join('/');
    const newPath = `${basePath}/${newName}`;

    const result = await this.client.performAction('move', {
      Nodes: [{Path: currentPath}],
      CopyMoveOptions: {TargetIsParent: false, TargetPath: newPath},
      AwaitStatus: 'Finished',
      AwaitTimeout: '5000ms',
    });

    return result.data;
  }

  async lookupNodeByPath({path}: {path: string}): Promise<RestNode | undefined> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.lookup({
      Scope: {Nodes: [{Path: path}]},
      Flags: ['WithPreSignedURLs'],
    });

    const node = result.data.Nodes?.[0];

    if (!Boolean(node)) {
      throw new Error(`File not found: ${path}`);
    }

    return node;
  }

  async lookupNodeByUuid({uuid}: {uuid: string}): Promise<RestNode | undefined> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.lookup({
      Scope: {Nodes: [{Uuid: uuid}]},
      Flags: ['WithPreSignedURLs'],
    });

    const node = result.data.Nodes?.[0];

    if (!Boolean(node)) {
      throw new Error(`File not found: ${uuid}`);
    }

    return node;
  }

  async getNodeVersions({uuid, flags}: {uuid: string; flags?: GetByUuidFlagsEnum[]}): Promise<NodeVersions> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.nodeVersions(uuid, {FilterBy: 'VersionsAll', Flags: flags});

    const validation = RestNodeVersionsSchema.safeParse(result.data.Versions);

    if (!validation.success) {
      this.logger.warn('Get node versions response validation failed:', {error: validation.error});
    }

    return result.data.Versions !== undefined ? result.data.Versions : [];
  }

  async getNode({id, flags}: {id: string; flags?: GetByUuidFlagsEnum[]}): Promise<Node> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.getByUuid(id, flags);

    const validation = RestNodeSchema.safeParse(result.data);

    if (!validation.success) {
      this.logger.warn('Get node response validation failed:', {error: validation.error});
    }

    return result.data;
  }

  async getAllNodes({
    path,
    limit = DEFAULT_LIMIT,
    offset = DEFAULT_OFFSET,
    sortBy,
    sortDirection,
    type,
    deleted = false,
  }: {
    path: string;
    limit?: number;
    offset?: number;
    sortBy?: string;
    sortDirection?: SortDirection;
    type?: RestIncomingNode['Type'];
    deleted?: boolean;
  }): Promise<RestNodeCollection> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const request: RestLookupRequest = {
      Scope: {Root: {Path: path}},
      Flags: ['WithPreSignedURLs'],
      Limit: `${limit}`,
      Offset: `${offset}`,
      Filters: {
        Type: type ?? 'UNKNOWN',
        Status: {
          Deleted: deleted ? 'Only' : 'Not',
        },
      },
      SortField: sortBy,
      SortDirDesc: Boolean(sortDirection) ? sortDirection === 'desc' : undefined,
    };

    const result = await this.client.lookup(request);

    return result.data;
  }

  async searchNodes({
    phrase,
    path = '',
    recursive,
    limit = DEFAULT_LIMIT,
    offset = DEFAULT_OFFSET,
    sortBy,
    sortDirection,
    type,
    tags,
    mimeTypes,
    hasPublicLink,
    creatorIds,
    deleted = false,
  }: {
    phrase: string;
    path?: string;
    recursive?: boolean;
    limit?: number;
    offset?: number;
    sortBy?: string;
    sortDirection?: SortDirection;
    type?: RestIncomingNode['Type'];
    tags?: string[];
    mimeTypes?: string[];
    hasPublicLink?: boolean;
    creatorIds?: string[];
    deleted?: boolean;
  }): Promise<RestNodeCollection> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const tagMetadataFilters = createTagMetadataFilters(tags ?? []);
    const mimeOp: 'Should' | 'Must' = mimeTypes !== undefined && mimeTypes.length > 1 ? 'Should' : 'Must';
    const creatorOp: 'Should' | 'Must' = creatorIds !== undefined && creatorIds.length > 1 ? 'Should' : 'Must';

    // `searchTerm == nil` drops the Text filter and sets `recursive = false`,
    // making the empty search view behave exactly like the browse listing (folders-first natural order).
    const hasPhrase = phrase.length > 0;
    const isRecursive = recursive ?? hasPhrase;

    const request: RestLookupRequest = {
      Scope: {Root: {Path: path}, Recursive: isRecursive},
      Filters: {
        ...(hasPhrase ? {Text: {SearchIn: 'BaseName', Term: phrase}} : {}),
        Type: Boolean(type) ? type : 'UNKNOWN',
        Status: {
          Deleted: deleted ? 'Only' : 'Not',
          ...(hasPublicLink !== undefined ? {HasPublicLink: hasPublicLink} : {}),
        },
        Metadata: [
          ...tagMetadataFilters,
          ...(mimeTypes?.map(term => {
            return {Namespace: MIME_NAMESPACE, Term: term, Operation: mimeOp};
          }) ?? []),
          ...(creatorIds?.map(term => {
            return {
              Namespace: USER_META_OWNER_UUID_NAMESPACE,
              Term: JSON.stringify(term),
              Operation: creatorOp,
            };
          }) ?? []),
        ],
      },
      Flags: ['WithPreSignedURLs'],
      Limit: `${limit}`,
      Offset: `${offset}`,
      SortField: sortBy,
      SortDirDesc: sortDirection !== undefined ? sortDirection === 'desc' : undefined,
    };

    const result = await this.client.lookup(request);

    return result.data;
  }

  private async createNode({
    path,
    uuid,
    type,
    versionId = '',
    templateUuid,
  }: {
    path: NonNullable<RestNodeLocator['Path']>;
    uuid: NonNullable<RestIncomingNode['ResourceUuid']>;
    type: RestIncomingNode['Type'];
    versionId?: RestIncomingNode['VersionId'];
    templateUuid?: NonNullable<RestIncomingNode['TemplateUuid']>;
  }): Promise<RestNodeCollection> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const response = await this.client.create({
      Inputs: [
        {
          Type: type,
          Locator: {Path: path.normalize('NFC')},
          ResourceUuid: uuid,
          VersionId: versionId,
          ...(templateUuid !== undefined ? {TemplateUuid: templateUuid} : {}),
        },
      ],
    });

    return response.data;
  }

  async createFile({
    path,
    uuid,
    versionId,
    templateUuid,
  }: {
    path: NonNullable<RestNodeLocator['Path']>;
    uuid: NonNullable<RestIncomingNode['ResourceUuid']>;
    versionId: NonNullable<RestIncomingNode['VersionId']>;
    templateUuid?: NonNullable<RestIncomingNode['TemplateUuid']>;
  }): Promise<RestNodeCollection> {
    return this.createNode({
      path,
      uuid,
      type: 'LEAF',
      versionId,
      templateUuid,
    });
  }

  async createFolder({
    path,
    uuid,
  }: {
    path: NonNullable<RestNodeLocator['Path']>;
    uuid: NonNullable<RestIncomingNode['ResourceUuid']>;
  }): Promise<RestNodeCollection> {
    return this.createNode({
      path,
      uuid,
      type: 'COLLECTION',
    });
  }

  async deleteNodePublicLink({uuid}: {uuid: string}): Promise<RestPublicLinkDeleteSuccess> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.deletePublicLink(uuid);

    return result.data;
  }

  /**
   * Creates a public link for sharing a node (file or folder).
   *
   * @param uuid - The UUID of the node to share
   * @param label - Optional label for the link
   * @param createPassword - Initial password to protect the link
   * @param passwordEnabled - Whether password protection is enabled (required if createPassword is provided)
   * @param accessEnd - Unix timestamp as string (e.g., '1765839600') for link expiration
   * @returns The created share link with its URL and metadata
   */
  async createNodePublicLink({
    uuid,
    link,
    createPassword,
    passwordEnabled,
  }: {
    uuid: string;
    link: RestShareLink;
    createPassword?: string;
    passwordEnabled?: boolean;
  }): Promise<RestShareLink> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const requestBody: {
      Link: RestShareLink;
      CreatePassword?: string;
      PasswordEnabled?: boolean;
    } = {
      Link: {
        ...link,
        Permissions: link.Permissions ?? ['Preview', 'Download'],
      },
    };

    if (createPassword !== undefined && createPassword.length > 0 && passwordEnabled === true) {
      requestBody.Link.PasswordRequired = true;
      requestBody.CreatePassword = createPassword;
      requestBody.PasswordEnabled = passwordEnabled;
    }

    const result = await this.client.createPublicLink(uuid, requestBody);

    return result.data;
  }

  async getNodePublicLink({uuid}: {uuid: string}): Promise<RestShareLink> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.getPublicLink(uuid);

    return result.data;
  }

  /**
   * Updates an existing public link's settings.
   *
   * @param linkUuid - The UUID of the link to update
   * @param link - The RestShareLink object with updated properties
   * @param createPassword - Set initial password (use when setting password for first time)
   * @param updatePassword - Update existing password (use when changing an existing password)
   * @param passwordEnabled - Enable or disable password protection
   * @returns The updated share link with new settings
   */
  async updateNodePublicLink({
    linkUuid,
    link,
    createPassword,
    updatePassword,
    passwordEnabled,
  }: {
    linkUuid: string;
    link: RestShareLink;
    createPassword?: string;
    updatePassword?: string;
    passwordEnabled?: boolean;
  }): Promise<RestShareLink> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const requestBody: {
      Link: RestShareLink;
      CreatePassword?: string;
      UpdatePassword?: string;
      PasswordEnabled?: boolean;
    } = {
      Link: link,
    };

    if (passwordEnabled !== undefined) {
      requestBody.PasswordEnabled = passwordEnabled;
      requestBody.Link.PasswordRequired = passwordEnabled;
    }

    if (createPassword !== undefined && createPassword.length > 0) {
      requestBody.CreatePassword = createPassword;
    }

    if (updatePassword !== undefined && updatePassword.length > 0) {
      requestBody.UpdatePassword = updatePassword;
    }

    const result = await this.client.updatePublicLink(linkUuid, requestBody);

    return result.data;
  }

  async createSelection({
    paths,
    abortController,
  }: {
    paths: readonly string[];
    abortController?: AbortController;
  }): Promise<string> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }
    if (
      paths.length === 0 ||
      paths.some(path => {
        return path.trim().length === 0;
      })
    ) {
      throw new Error('At least one non-empty node path is required');
    }

    const result = await this.client.createSelection(
      {
        Nodes: paths.map(Path => {
          return {Path: Path.normalize('NFC')};
        }) as RestSelection['Nodes'],
      },
      {
        signal: abortController?.signal,
        'axios-retry': {retries: 0},
      },
    );
    const uuid = result.data.Uuid;

    if (uuid === undefined || uuid.trim().length === 0) {
      throw new Error('Cells did not return a selection UUID');
    }

    return uuid;
  }

  async downloadSelectionArchive({
    paths,
    archiveParentPath,
    abortController,
  }: {
    paths: readonly string[];
    archiveParentPath: string;
    abortController?: AbortController;
  }): Promise<ReadableStream<Uint8Array>> {
    if (this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }
    if (archiveParentPath.trim().length === 0) {
      throw new Error('An archive parent path is required');
    }

    const selectionUuid = await this.createSelection({paths, abortController});
    const archivePath = `${archiveParentPath.normalize('NFC').replace(/\/+$/, '')}/${selectionUuid}-selection.zip`;
    const {body, contentType} = await this.storageService.getObject({path: archivePath, abortController});
    const normalizedContentType = contentType?.split(';', 1)[0]?.trim().toLowerCase();
    const supportedContentTypes = new Set([
      'application/zip',
      'application/x-zip-compressed',
      'application/octet-stream',
    ]);

    const hasContentType = normalizedContentType !== undefined && normalizedContentType.length > 0;

    if (!hasContentType || !supportedContentTypes.has(normalizedContentType)) {
      await body.cancel().catch(() => {
        return undefined;
      });
      throw new Error(
        hasContentType
          ? `Cells returned an unexpected archive content type: ${normalizedContentType}`
          : 'Cells returned an archive without a ZIP content type',
      );
    }

    return validateZipStream(body);
  }

  async getAllTags(): Promise<RestNamespaceValuesResponse> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.listNamespaceValues(USER_META_TAGS_NAMESPACE);

    return result.data;
  }

  async setNodeTags({uuid, tags}: {uuid: string; tags: string[]}): Promise<RestNode> {
    if (this.client === null || this.storageService === null) {
      throw new Error(CONFIGURATION_ERROR);
    }

    const result = await this.client.patchNode(uuid, {
      MetaUpdates: [
        {
          Operation: tags.length > 0 ? 'PUT' : 'DELETE',
          UserMeta: {Namespace: USER_META_TAGS_NAMESPACE, JsonValue: this.transformTagsToJson(tags)},
        },
      ],
    });

    return result.data;
  }

  private transformTagsToJson(tags: string[]): string {
    return JSON.stringify(tags.join(','));
  }
}
