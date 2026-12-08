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

import {isUndefined} from '@sindresorhus/is';
import {Task} from 'true-myth';
import type {Result} from 'true-myth';

import type {CellsUploadGateway, CellsUploadGatewayError, UploadDraftRequest} from './gateway';
import type {DraftIdentity, UploadSource} from './identity';
import {createCellsUploadProcess, type CellsUploadProcess, type CellsUploadProcessDependencies} from './process';
import {describe, expect, it} from 'vitest';

const source: UploadSource = {blob: new Blob(['data']), name: 'file.txt', contentType: 'text/plain', size: 4};
const path = 'wire-cells-web/conversation-1';

const required = <T>(value: T | undefined): T => {
  expect(value).toBeDefined();
  return value as T;
};

const unwrapResult = <T, E>(result: Result<T, E>): T => {
  expect(result.isOk).toBe(true);
  return result.unwrapOr(undefined as never);
};

type DeferredTask<Value, Failure> = {
  readonly value: Task<Value, Failure>;
  readonly resolve: (value?: Value) => void;
  readonly reject: (error: Failure) => void;
};

type CellsUploadProcessTestSetup = {
  readonly process: CellsUploadProcess;
  readonly uploads: UploadDraftRequest[];
  readonly uploadTasks: DeferredTask<DraftIdentity, CellsUploadGatewayError<'upload'>>[];
  readonly aborts: AbortController[];
  readonly published: string[];
  readonly discarded: string[];
  readonly setFailure: (mode?: 'publish' | 'discard') => void;
};

function createDeferredTask<Value, Failure>(defaultValue: Value): DeferredTask<Value, Failure> {
  let resolve: ((value?: Value) => void) | undefined;
  let reject: ((error: Failure) => void) | undefined;
  const value = new Task<Value, Failure>((resolveTask, rejectTask) => {
    resolve = nextValue => {
      if (isUndefined(nextValue)) {
        resolveTask(defaultValue);

        return;
      }

      resolveTask(nextValue);
    };
    reject = rejectTask;
  });

  if (isUndefined(resolve) || isUndefined(reject)) {
    throw new Error('Deferred task callbacks were not created');
  }

  return {value, resolve, reject};
}

const setup = (
  failure?: 'publish' | 'discard' | 'mismatch',
  duplicateAttemptIds = false,
  remoteIdentity: DraftIdentity = {uploadId: 'upload-1', resourceUuid: 'resource-1', versionId: 'version-1'},
): CellsUploadProcessTestSetup => {
  const uploads: UploadDraftRequest[] = [];
  const uploadTasks: DeferredTask<DraftIdentity, CellsUploadGatewayError<'upload'>>[] = [];
  const aborts: AbortController[] = [];
  const published = [] as string[];
  const discarded = [] as string[];
  let failureMode = failure;
  const gateway: CellsUploadGateway = {
    uploadDraft: request => {
      uploads.push(request);
      if (failureMode === 'mismatch') {
        return Task.reject<DraftIdentity, CellsUploadGatewayError<'upload'>>({
          kind: 'gatewayError',
          operation: 'publish' as CellsUploadGatewayError<'upload'>['operation'],
          cause: 'mismatched-operation',
        });
      }
      const task = createDeferredTask<DraftIdentity, CellsUploadGatewayError<'upload'>>(remoteIdentity);
      uploadTasks.push(task);
      return task.value;
    },
    publishDraft: identity => {
      published.push(identity.versionId);
      return failureMode === 'publish'
        ? Task.reject<void, CellsUploadGatewayError<'publish'>>({
            kind: 'gatewayError',
            operation: 'publish',
            cause: 'offline',
          })
        : Task.resolve<void, never>(undefined);
    },
    discardDraft: identity => {
      discarded.push(identity.versionId);
      return failureMode === 'discard'
        ? Task.reject<void, CellsUploadGatewayError<'discard'>>({
            kind: 'gatewayError',
            operation: 'discard',
            cause: 'offline',
          })
        : Task.resolve<void, never>(undefined);
    },
  };
  let resource = 0;
  let version = 0;
  let attempt = 0;
  const dependencies: CellsUploadProcessDependencies = {
    gateway,
    createResourceUuid: () => {
      return `resource-${++resource}`;
    },
    createVersionUuid: () => {
      return `version-${++version}`;
    },
    createAttemptId: () => {
      return duplicateAttemptIds ? 'attempt-1' : `attempt-${++attempt}`;
    },
    createAbortController: () => {
      const controller = new AbortController();
      aborts.push(controller);
      return controller;
    },
  };
  return {
    process: createCellsUploadProcess('upload-1', source, path, dependencies),
    uploads,
    uploadTasks,
    aborts,
    published,
    discarded,
    setFailure: (mode?: 'publish' | 'discard') => {
      failureMode = mode;
    },
  };
};

type UploadTaskResult<T, E> = {isOk: boolean; value?: T; error?: E};

const unwrap = async <T, E>(promise: PromiseLike<UploadTaskResult<T, E>>): Promise<UploadTaskResult<T, E>> => {
  const result = await promise;
  expect(result.isOk).toBe(true);
  return result;
};

describe('createCellsUploadProcess', () => {
  it('uploads successfully and emits ordered snapshots', async () => {
    const fixture = setup();
    const snapshots: string[] = [];
    const subscription = fixture.process.subscribe(snapshot => {
      return snapshots.push(snapshot.kind);
    });
    expect(subscription.isOk).toBe(true);
    const start = fixture.process.start();
    required(fixture.uploads[0]).onProgress(0.25);
    required(fixture.uploadTasks[0]).resolve(undefined);
    await unwrap(start);
    expect(snapshots).toEqual(['queued', 'uploading', 'uploading', 'draftReady']);
  });

  it('forwards every progress update before upload completion', async () => {
    const fixture = setup();
    const progressSnapshots: number[] = [];
    fixture.process.subscribe(snapshot => {
      if (snapshot.kind === 'uploading') {
        progressSnapshots.push(snapshot.progress);
      }
    });

    const start = fixture.process.start();
    const request = required(fixture.uploads[0]);
    request.onProgress(0.1);
    request.onProgress(0.45);
    request.onProgress(0.8);
    expect(progressSnapshots).toEqual([0, 0.1, 0.45, 0.8]);

    required(fixture.uploadTasks[0]).resolve(undefined);
    await unwrap(start);
  });

  it('uses the repository-returned remote identity after upload', async () => {
    const remoteIdentity: DraftIdentity = {
      uploadId: 'upload-1',
      resourceUuid: 'remote-resource',
      versionId: 'remote-version',
    };
    const fixture = setup(undefined, false, remoteIdentity);
    const start = fixture.process.start();
    required(fixture.uploadTasks[0]).resolve(undefined);
    await unwrap(start);

    expect(fixture.process.snapshot().unwrapOr({kind: 'cancelled', identity: {uploadId: 'missing'}, source})).toEqual({
      kind: 'draftReady',
      identity: remoteIdentity,
      source,
    });
    await unwrap(fixture.process.publish());
    expect(fixture.published).toEqual(['remote-version']);
  });

  it('reports typed upload failure and aborts only the active attempt', async () => {
    const fixture = setup();
    const start = fixture.process.start();
    required(fixture.uploadTasks[0]).reject({kind: 'gatewayError', operation: 'upload', cause: 'offline'});
    const result = await start;
    expect(result.isErr).toBe(true);
    expect(
      fixture.process.snapshot().unwrapOr({kind: 'cancelled', identity: {uploadId: 'missing'}, source}),
    ).toMatchObject({kind: 'uploadFailed'});
    expect(required(fixture.aborts[0]).signal.aborted).toBe(false);
  });

  it('cancels queued work without creating a controller and is idempotent', async () => {
    const fixture = setup();
    await unwrap(fixture.process.cancel());
    expect(fixture.aborts).toHaveLength(0);
    await unwrap(fixture.process.cancel());
    expect(
      fixture.process.snapshot().unwrapOr({kind: 'queued', identity: {uploadId: 'missing'}, source}),
    ).toMatchObject({kind: 'cancelled'});
  });

  it('aborts an active upload and suppresses its late result', async () => {
    const fixture = setup();
    const start = fixture.process.start();
    await unwrap(fixture.process.cancel());
    required(fixture.uploads[0]).onProgress(0.9);
    required(fixture.uploadTasks[0]).resolve(undefined);
    await unwrap(start);
    expect(required(fixture.aborts[0]).signal.aborted).toBe(true);
    expect(
      fixture.process.snapshot().unwrapOr({kind: 'queued', identity: {uploadId: 'missing'}, source}),
    ).toMatchObject({kind: 'cancelled'});
  });

  it('does not publish a cancelled upload', async () => {
    const fixture = setup();
    const start = fixture.process.start();
    await unwrap(fixture.process.cancel());
    required(fixture.uploadTasks[0]).resolve(undefined);
    await unwrap(start);

    expect((await fixture.process.publish()).isErr).toBe(true);
    expect(fixture.published).toEqual([]);
  });

  it('suppresses stale progress callbacks after a retry starts', async () => {
    const fixture = setup();
    const first = fixture.process.start();
    const firstRequest = required(fixture.uploads[0]);
    expect(firstRequest.path).toBe(path);
    firstRequest.onProgress(0.25);
    required(fixture.uploadTasks[0]).reject({kind: 'gatewayError', operation: 'upload', cause: 'offline'});
    await first;

    const retry = fixture.process.retryUpload();
    const secondRequest = required(fixture.uploads[1]);
    expect(secondRequest.path).toBe(path);
    expect(secondRequest.source.blob).toBe(source.blob);
    expect(secondRequest.identity).toMatchObject({resourceUuid: 'resource-2', versionId: 'version-2'});
    expect(secondRequest.attemptId).toBe('attempt-2');
    const snapshots: string[] = [];
    required(
      fixture.process.subscribe(snapshot => {
        return snapshots.push(snapshot.kind);
      }),
    );
    firstRequest.onProgress(0.9);
    firstRequest.onProgress(1);
    expect(
      fixture.process.snapshot().unwrapOr({kind: 'cancelled', identity: {uploadId: 'missing'}, source}),
    ).toMatchObject({
      kind: 'uploading',
      progress: 0,
    });
    required(fixture.uploadTasks[1]).resolve(undefined);
    await unwrap(retry);
    expect(snapshots).toEqual(['uploading', 'draftReady']);
  });

  it('isolates retries when the injected attempt IDs are duplicated', async () => {
    const fixture = setup(undefined, true);
    const first = fixture.process.start();
    const firstRequest = required(fixture.uploads[0]);
    required(fixture.uploadTasks[0]).reject({kind: 'gatewayError', operation: 'upload', cause: 'offline'});
    await first;

    const retry = fixture.process.retryUpload();
    const secondRequest = required(fixture.uploads[1]);
    expect(secondRequest.attemptId).toBe(firstRequest.attemptId);
    firstRequest.onProgress(0.9);
    expect(
      fixture.process.snapshot().unwrapOr({kind: 'cancelled', identity: {uploadId: 'missing'}, source}),
    ).toMatchObject({
      kind: 'uploading',
      progress: 0,
    });
    required(fixture.uploadTasks[1]).resolve(undefined);
    await unwrap(retry);
  });

  it('normalizes a mismatched gateway operation at the process boundary', async () => {
    const fixture = setup('mismatch');
    const result = await fixture.process.start();
    expect(result).toMatchObject({
      isErr: true,
      error: {
        kind: 'gatewayError',
        operation: 'upload',
        cause: {kind: 'gatewayError', operation: 'publish', cause: 'mismatched-operation'},
      },
    });
    expect(
      fixture.process.snapshot().unwrapOr({kind: 'cancelled', identity: {uploadId: 'missing'}, source}),
    ).toMatchObject({
      kind: 'uploadFailed',
      error: {
        kind: 'uploadFailed',
        cause: {kind: 'gatewayError', operation: 'upload'},
      },
    });
  });

  it('suppresses a late failure after cancellation', async () => {
    const fixture = setup();
    const start = fixture.process.start();
    const request = required(fixture.uploads[0]);
    await unwrap(fixture.process.cancel());
    request.onProgress(0.9);
    required(fixture.uploadTasks[0]).reject({kind: 'gatewayError', operation: 'upload', cause: 'late'});
    await unwrap(start);
    expect(
      fixture.process.snapshot().unwrapOr({kind: 'queued', identity: {uploadId: 'missing'}, source}),
    ).toMatchObject({
      kind: 'cancelled',
    });
  });

  it('reports publish and discard failures with recoverable clean states', async () => {
    const publishFailure = setup('publish');
    const publishStart = publishFailure.process.start();
    required(publishFailure.uploadTasks[0]).resolve(undefined);
    await publishStart;
    expect((await publishFailure.process.publish()).isErr).toBe(true);
    expect(
      publishFailure.process.snapshot().unwrapOr({kind: 'queued', identity: {uploadId: 'missing'}, source}),
    ).toEqual({
      kind: 'publishFailed',
      identity: {uploadId: 'upload-1', resourceUuid: 'resource-1', versionId: 'version-1'},
      source,
      error: {kind: 'publishFailed', cause: {kind: 'gatewayError', operation: 'publish', cause: 'offline'}},
    });

    const discardFailure = setup('discard');
    const discardStart = discardFailure.process.start();
    required(discardFailure.uploadTasks[0]).resolve(undefined);
    await discardStart;
    expect((await discardFailure.process.discard()).isErr).toBe(true);
    expect(
      discardFailure.process.snapshot().unwrapOr({kind: 'queued', identity: {uploadId: 'missing'}, source}),
    ).toMatchObject({
      kind: 'discardFailed',
      error: {kind: 'discardFailed', cause: {kind: 'gatewayError', operation: 'discard', cause: 'offline'}},
    });
  });

  it('retries publish and discard successfully after their failures', async () => {
    const publishFixture = setup('publish');
    const publishStart = publishFixture.process.start();
    required(publishFixture.uploadTasks[0]).resolve(undefined);
    await unwrap(publishStart);
    await publishFixture.process.publish();
    publishFixture.setFailure();
    await unwrap(publishFixture.process.retryPublish());
    expect(
      publishFixture.process.snapshot().unwrapOr({kind: 'queued', identity: {uploadId: 'missing'}, source}),
    ).toEqual({
      kind: 'published',
      identity: {uploadId: 'upload-1', resourceUuid: 'resource-1', versionId: 'version-1'},
      source,
    });

    const discardFixture = setup('discard');
    const discardStart = discardFixture.process.start();
    required(discardFixture.uploadTasks[0]).resolve(undefined);
    await unwrap(discardStart);
    await discardFixture.process.discard();
    discardFixture.setFailure();
    await unwrap(discardFixture.process.retryDiscard());
    expect(
      discardFixture.process.snapshot().unwrapOr({kind: 'queued', identity: {uploadId: 'missing'}, source}),
    ).toEqual({
      kind: 'discarded',
      identity: {uploadId: 'upload-1', resourceUuid: 'resource-1', versionId: 'version-1'},
      source,
    });
  });

  it('publishes and discards through the gateway', async () => {
    const fixture = setup();
    const start = fixture.process.start();
    required(fixture.uploadTasks[0]).resolve(undefined);
    await unwrap(start);
    await unwrap(fixture.process.publish());
    expect(fixture.published).toEqual(['version-1']);

    const second = setup();
    const secondStart = second.process.start();
    required(second.uploadTasks[0]).resolve(undefined);
    await unwrap(secondStart);
    await unwrap(second.process.discard());
    expect(second.discarded).toEqual(['version-1']);
  });

  it('notifies subscribers synchronously in registration order and supports unsubscribe', async () => {
    const fixture = setup();
    const events: string[] = [];
    const first = fixture.process.subscribe(() => {
      return events.push('first');
    });
    const second = fixture.process.subscribe(() => {
      return events.push('second');
    });
    expect(events).toEqual(['first', 'second']);
    unwrapResult(first)();
    const start = fixture.process.start();
    required(fixture.uploadTasks[0]).resolve(undefined);
    await start;
    expect(events).toEqual(['first', 'second', 'second', 'second']);
    const before = events.length;
    unwrapResult(
      fixture.process.subscribe(() => {
        return events.push('third');
      }),
    )();
    expect(events.length).toBe(before + 1);
    expect(second.isOk).toBe(true);
  });

  it('releases terminal process state and rejects later snapshots', async () => {
    const fixture = setup();
    const start = fixture.process.start();
    required(fixture.uploadTasks[0]).resolve(undefined);
    await start;
    await fixture.process.publish();
    expect(fixture.process.release().isOk).toBe(true);
    expect(fixture.process.snapshot().isErr).toBe(true);
    const restartedProcessResult = await fixture.process.start();

    expect(restartedProcessResult.isErr).toBe(true);
  });
});
