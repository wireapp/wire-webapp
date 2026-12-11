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

import {GetObjectCommand, S3Client, S3ServiceException} from '@aws-sdk/client-s3';
import {Upload} from '@aws-sdk/lib-storage';
import {XhrHttpHandler} from '@aws-sdk/xhr-http-handler';
import {createClock, type Clock} from '@enormora/clock/clock';
import {isUndefined} from '@sindresorhus/is';
import {FetchHttpHandler} from '@smithy/fetch-http-handler';

import {CellsStorage, CellsStorageError} from './cellsStorage';

import {AccessTokenStore} from '../../auth/accessTokenStore';

interface S3ServiceConfig {
  apiKey?: string;
  bucket: string;
  endpoint: string;
  region: string;
}

type S3ServiceOptions = {
  readonly accessTokenStore: AccessTokenStore;
  readonly config: S3ServiceConfig;
  readonly dependencies?: Partial<S3ServiceDependencies>;
};

type S3ServiceDependencies = {
  readonly clock: Clock;
  readonly createS3Client: (configuration: S3ClientConfiguration) => S3Client;
  readonly createUpload: (configuration: S3UploadConfiguration) => Pick<Upload, 'on' | 'done'>;
};

type S3ClientConfiguration = NonNullable<ConstructorParameters<typeof S3Client>[0]>;
type S3UploadConfiguration = ConstructorParameters<typeof Upload>[0];

function createS3Client(configuration: S3ClientConfiguration): S3Client {
  return new S3Client(configuration);
}

function createUpload(configuration: S3UploadConfiguration): Upload {
  return new Upload(configuration);
}

export const MAX_QUEUE_SIZE = 3;
export const PART_SIZE = 10_485_760; // 10 MiB in bytes

const createReliableXhrHttpHandler = (abortSignal?: AbortSignal): XhrHttpHandler => {
  const requestHandler = new XhrHttpHandler();
  const handle = requestHandler.handle.bind(requestHandler);
  requestHandler.handle = async (request, options) => {
    const handlerOptions = abortSignal === undefined ? options : {...(options ?? {}), abortSignal};
    const result = await handle(request, handlerOptions);
    if (result.response.statusCode === 0) {
      throw new Error('XHR request failed before receiving an HTTP response');
    }

    return result;
  };
  return requestHandler;
};

export const createAbortableXhrHttpHandler = (abortSignal: AbortSignal): XhrHttpHandler => {
  return createReliableXhrHttpHandler(abortSignal);
};

export class S3Service implements CellsStorage {
  private config: S3ServiceConfig;
  private bucket: string;
  private accessTokenStore: AccessTokenStore;
  private readonly dependencies: S3ServiceDependencies;
  private client: S3Client;
  private currentAccessToken: string | undefined = undefined;

  constructor(options: S3ServiceOptions) {
    this.config = options.config;
    this.bucket = options.config.bucket;
    this.accessTokenStore = options.accessTokenStore;
    this.dependencies = {
      clock: options.dependencies?.clock ?? createClock(),
      createS3Client: options.dependencies?.createS3Client ?? createS3Client,
      createUpload: options.dependencies?.createUpload ?? createUpload,
    };
    const initialToken = options.accessTokenStore.getAccessToken();
    this.client = this.createS3Client({accessToken: initialToken});
    this.currentAccessToken = initialToken;
  }

  async getObject({
    path,
    abortController,
  }: {
    path: string;
    abortController?: AbortController;
  }): Promise<{body: ReadableStream<Uint8Array>; contentType?: string}> {
    // Downloads need Fetch streaming and no retries: Cells consumes the selection on GET.
    // Keep the upload XHR client separate and read the latest token after selection creation.
    const client = this.createS3Client({
      accessToken: this.accessTokenStore.getAccessToken(),
      requestHandler: new FetchHttpHandler(),
      maxAttempts: 1,
    });
    const response = await client.send(
      new GetObjectCommand({Bucket: this.bucket, Key: path}),
      abortController === undefined ? undefined : {abortSignal: abortController.signal},
    );
    const body = response.Body?.transformToWebStream();

    if (body === undefined) {
      throw new CellsStorageError('Cells returned an empty archive response');
    }

    return {body, contentType: response.ContentType};
  }

  async putObject({
    path,
    file,
    metadata,
    progressCallback,
    abortController,
  }: {
    path: string;
    file: File;
    metadata?: Record<string, string>;
    progressCallback?: (progress: number) => void;
    abortController?: AbortController;
  }): Promise<void> {
    const client = this.getS3Client(abortController?.signal);

    const upload = this.dependencies.createUpload({
      client,
      partSize: PART_SIZE,
      queueSize: MAX_QUEUE_SIZE,
      leavePartsOnError: false,
      params: {
        Bucket: this.bucket,
        Body: file,
        Key: path,
        ContentType: file.type,
        ContentLength: file.size,
        Metadata: metadata,
      },
      abortController,
    });

    if (progressCallback !== undefined) {
      upload.on('httpUploadProgress', progress => {
        if (
          progress?.loaded === undefined ||
          progress?.loaded <= 0 ||
          progress?.total === undefined ||
          progress?.total <= 0
        ) {
          return;
        }
        progressCallback(progress.loaded / progress.total);
      });
    }

    try {
      await upload.done();
    } catch (caught: unknown) {
      if (caught instanceof S3ServiceException && caught.name === 'EntityTooLarge') {
        throw new CellsStorageError(
          'The object was too large. To upload objects larger than 5GB, use the S3 console (160GB max) or the multipart upload API (5TB max).',
          caught,
        );
      } else if (caught instanceof S3ServiceException) {
        throw new CellsStorageError(
          `Error from S3 while uploading object to ${this.bucket}. ${caught.name}: ${caught.message}`,
          caught,
        );
      }
      throw caught;
    }
  }

  private getS3Client(abortSignal?: AbortSignal): S3Client {
    if (abortSignal !== undefined) {
      return this.createS3Client({accessToken: this.accessTokenStore.getAccessToken(), abortSignal});
    }

    if (this.config.apiKey !== undefined && this.config.apiKey.length > 0) {
      return this.client;
    }

    const currentAccessToken = this.accessTokenStore.getAccessToken();
    const tokenExpiration = this.accessTokenStore.tokenExpirationDate;

    // Recreate the client if the access token has changed or expired
    const shouldRecreate =
      this.currentAccessToken !== currentAccessToken ||
      isUndefined(tokenExpiration) ||
      tokenExpiration <= this.dependencies.clock.currentUnixEpochMilliseconds;

    if (shouldRecreate) {
      const newClient = this.createS3Client({accessToken: currentAccessToken});
      this.client = newClient;
      this.currentAccessToken = currentAccessToken;
      return newClient;
    }

    return this.client;
  }

  private createS3Client({
    accessToken,
    abortSignal,
    maxAttempts,
    requestHandler = createReliableXhrHttpHandler(abortSignal),
  }: {
    accessToken: string | undefined;
    abortSignal?: AbortSignal;
    maxAttempts?: number;
    requestHandler?: XhrHttpHandler | FetchHttpHandler;
  }): S3Client {
    return this.dependencies.createS3Client({
      endpoint: this.config.endpoint,
      forcePathStyle: true,
      region: this.config.region,
      requestHandler,
      ...(maxAttempts === undefined ? {} : {maxAttempts}),
      credentials: async () => {
        if (this.config.apiKey !== undefined && this.config.apiKey.length > 0) {
          return {
            accessKeyId: this.config.apiKey,
            secretAccessKey: 'gatewaysecret',
          };
        }

        if (accessToken === undefined || accessToken.length === 0) {
          throw new Error('No access token available for S3 authentication');
        }

        return {
          accessKeyId: accessToken,
          secretAccessKey: 'gatewaysecret',
        };
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
  }
}
